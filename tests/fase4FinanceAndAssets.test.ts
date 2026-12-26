import assert from "node:assert/strict";
import test from "node:test";
import { MemberTransactionAsset, type GroupMemberProfile, type TenantGroup } from "@prisma/client";

import { WalletBankService } from "../src/services/member/walletBank.service";
import { CareerPrestigeService } from "../src/services/rpg/careerPrestige.service";
import {
  PINJOL_LATE_FEE_DAILY_PCT,
  PINJOL_LATE_FEE_MAX_PCT,
  STARTUP_CORPORATE_TAX_PERCENT,
  STARTUP_DIVIDEND_COOLDOWN_MS,
  STARTUP_DIVIDEND_MAX_CYCLES,
} from "../src/services/rpg/careerPrestigeCatalog";
import { RpgEconomyService } from "../src/services/rpg/rpgEconomy.service";
import { RpgExpansionService } from "../src/services/rpg/rpgExpansion.service";
import {
  computeLoanLateFee,
  computeMemberNetWorthBreakdown,
  getLoanTotalDue,
} from "../src/services/rpg/netWorth";
import { evaluateMoneyTransferPolicy } from "../src/services/rpg/economy/p2pTransferPolicy";
import { PROPERTY_MAX_ACCUMULATION_HOURS } from "../src/services/rpg/rpgExpansionCatalog";
import {
  createDefaultRpgState,
  parseRpgState,
  serializeRpgState,
  withCareer,
  withCrateDelta,
  withItemDelta,
  withPendingWealthTax,
} from "../src/services/rpg/rpgState";
import { buildMemberProfile, buildTenantGroup } from "./helpers/factories";

function makeMultiHarness(initialProfiles: GroupMemberProfile[], initialTreasury = 50_000_000n) {
  const byKey = new Map<string, GroupMemberProfile>();
  const byId = new Map<string, GroupMemberProfile>();
  for (const p of initialProfiles) {
    byKey.set(`${p.groupJid}:${p.userJid}`, { ...p });
    byId.set(p.id, byKey.get(`${p.groupJid}:${p.userJid}`)!);
  }
  let tenant: TenantGroup = buildTenantGroup({
    groupJid: initialProfiles[0]?.groupJid ?? "120@g.us",
    treasuryBalance: initialTreasury,
  });
  const txLogs: {
    userJid: string;
    asset: MemberTransactionAsset;
    type: string;
    amount: bigint;
    balanceBefore?: bigint;
    balanceAfter?: bigint;
    note?: string;
  }[] = [];

  const findOrCreate = async (groupJid: string, userJid: string): Promise<GroupMemberProfile> => {
    const key = `${groupJid}:${userJid}`;
    let found = byKey.get(key);
    if (!found) {
      found = buildMemberProfile({ id: `p_${String(byKey.size + 1)}`, groupJid, userJid });
      byKey.set(key, found);
      byId.set(found.id, found);
    }
    return Promise.resolve({ ...found });
  };

  const applyData = (id: string, data: Record<string, unknown>): GroupMemberProfile => {
    const cur = byId.get(id)!;
    const next: GroupMemberProfile = { ...cur };
    for (const k of ["moneyBalance", "bankBalance", "totalMoneyEarned"] as const) {
      const op = data[k] as { increment?: bigint; decrement?: bigint } | bigint | undefined;
      if (typeof op === "bigint") next[k] = op;
      else if (op && typeof op === "object") {
        if (op.increment) next[k] += op.increment;
        if (op.decrement) next[k] -= op.decrement;
      }
    }
    for (const k of ["experience", "pointsBalance", "totalPointsEarned"] as const) {
      const op = data[k] as { increment?: number; decrement?: number } | number | undefined;
      if (typeof op === "number") next[k] = op;
      else if (op && typeof op === "object") {
        if (op.increment) next[k] += op.increment;
        if (op.decrement) next[k] -= op.decrement;
      }
    }
    if ("rpgState" in data) next.rpgState = data.rpgState as GroupMemberProfile["rpgState"];
    byId.set(id, next);
    byKey.set(`${next.groupJid}:${next.userJid}`, next);
    return { ...next };
  };

  const tx = {
    tenantGroup: {
      findUnique: async () => Promise.resolve({ ...tenant }),
      update: async ({ data }: { data: { treasuryBalance: bigint } }) => {
        tenant = { ...tenant, treasuryBalance: data.treasuryBalance };
        return Promise.resolve({ ...tenant });
      },
    },
    groupMemberProfile: {
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; moneyBalance?: { gte?: bigint }; bankBalance?: { gte?: bigint } };
        data: Record<string, unknown>;
      }) => {
        const cur = byId.get(where.id);
        if (!cur) return { count: 0 };
        if (where.moneyBalance?.gte !== undefined && cur.moneyBalance < where.moneyBalance.gte) {
          return { count: 0 };
        }
        if (where.bankBalance?.gte !== undefined && cur.bankBalance < where.bankBalance.gte) {
          return { count: 0 };
        }
        applyData(where.id, data);
        return { count: 1 };
      },
      findUniqueOrThrow: async ({ where }: { where: { id: string } }) =>
        Promise.resolve({ ...byId.get(where.id)! }),
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) =>
        Promise.resolve(applyData(where.id, data)),
    },
  };

  const db = {
    $transaction: async <T>(fn: (arg: typeof tx) => Promise<T>) => fn(tx),
    groupMemberProfile: {
      findMany: async () => Promise.resolve(Array.from(byId.values()).map((p) => ({ ...p }))),
    },
    tenantGroup: { findUnique: async () => Promise.resolve({ ...tenant }) },
  };

  const profileRepo = {
    findOrCreate,
    findByGroupAndUser: async (g: string, u: string) =>
      Promise.resolve(byKey.get(`${g}:${u}`) ? { ...byKey.get(`${g}:${u}`)! } : null),
    listAllByGroup: async () => Promise.resolve(Array.from(byId.values()).map((p) => ({ ...p }))),
    getPositionByWealth: async () => Promise.resolve(1),
  };

  const txRepo = {
    create: async (entry: {
      userJid: string;
      asset: MemberTransactionAsset;
      type: string;
      amount: number | bigint;
      balanceBefore?: number | bigint;
      balanceAfter?: number | bigint;
      note?: string;
    }) => {
      txLogs.push({
        userJid: entry.userJid,
        asset: entry.asset,
        type: entry.type,
        amount: BigInt(entry.amount),
        balanceBefore: entry.balanceBefore !== undefined ? BigInt(entry.balanceBefore) : undefined,
        balanceAfter: entry.balanceAfter !== undefined ? BigInt(entry.balanceAfter) : undefined,
        note: entry.note,
      });
      return Promise.resolve({});
    },
  };

  return {
    db,
    profileRepo,
    txRepo,
    txLogs,
    getProfile: (g: string, u: string) => byKey.get(`${g}:${u}`)!,
    getTreasury: () => tenant.treasuryBalance,
  };
}

void test("Fase 4.1: .tf auto-debits Bank first then Wallet, writes exact BANK/MONEY ledgers, and counts net received in weekly cap", async () => {
  const now = new Date("2026-12-26T05:00:00Z");
  const u1 = "628111@s.whatsapp.net";
  const u2 = "628222@s.whatsapp.net";
  const h = makeMultiHarness([
    buildMemberProfile({
      id: "s1",
      groupJid: "120@g.us",
      userJid: u1,
      level: 80,
      messageCount: 100,
      bankBalance: 1_200_000n,
      moneyBalance: 1_000_000n,
      createdAt: new Date(now.getTime() - 48 * 3_600_000),
    }),
    buildMemberProfile({
      id: "r1",
      groupJid: "120@g.us",
      userJid: u2,
      level: 30,
      messageCount: 100,
      moneyBalance: 0n,
      createdAt: new Date(now.getTime() - 48 * 3_600_000),
    }),
  ]);

  const wallet = new WalletBankService(h.profileRepo as never, h.txRepo as never, h.db as never);
  const res = await wallet.transferMoney("120@g.us", u1, u2, 2_000_000n, now, {
    recipientIsMember: true,
  });

  // Bank 1.2jt drained first, then 800rb from Wallet; 5% fee = 100rb -> net received 1.9jt
  assert.equal(res.bankPaid, 1_200_000n);
  assert.equal(res.walletPaid, 800_000n);
  assert.equal(res.senderBankBalance, 0n);
  assert.equal(res.senderMoneyBalance, 200_000n);
  assert.equal(res.receivedAmount, 1_900_000n);
  assert.equal(res.tax, 100_000n);

  // Verify BANK ledger and MONEY ledger exist and balance math holds
  assert.ok(h.txLogs.some((l) => l.asset === MemberTransactionAsset.BANK && l.amount === -1_200_000n));
  assert.ok(h.txLogs.some((l) => l.asset === MemberTransactionAsset.MONEY && l.amount === -700_000n));
  assert.ok(h.txLogs.some((l) => l.asset === MemberTransactionAsset.MONEY && l.amount === -100_000n && l.type === "TAX_DEBIT"));

  // Weekly receive cap counts NET received (1.9jt, not 2jt gross)
  const recipientState = parseRpgState(h.getProfile("120@g.us", u2).rpgState);
  assert.equal(recipientState.dailyTransferIn.amount, "1900000");

  const nextEval = evaluateMoneyTransferPolicy({
    senderTransferOut: { dateKey: "2026-12-26", amount: "0" },
    targetTransferIn: recipientState.dailyTransferIn,
    targetKey: u2,
    amount: 1_150_000n, // net = 1,092,500 -> 1.9jt + 1,092,500 = 2,992,500 <= 3jt cap!
    senderLevel: 80,
    targetLevel: 30,
    todayKey: "2026-12-26",
    nowMs: now.getTime(),
  });
  assert.equal(nextEval.receivedAmount, 1_092_500n);
});

void test("Fase 4.2: Pinjol requires Lv.2 career or property, blocks pending wealth tax, accrues +2%/day late fee (cap 50%), and repays Bank-first", async () => {
  const t0 = new Date("2026-12-01T05:00:00Z");
  const u1 = "628111@s.whatsapp.net";
  const stLv1Career = withCareer(createDefaultRpgState(), { jobId: "kurir", level: 1, shiftsDone: 0 });
  const h = makeMultiHarness([
    buildMemberProfile({
      id: "p1",
      groupJid: "120@g.us",
      userJid: u1,
      level: 30,
      experience: 50_000,
      moneyBalance: 10_000_000n,
      bankBalance: 20_000_000n,
      createdAt: new Date(t0.getTime() - 48 * 3_600_000),
      rpgState: serializeRpgState(stLv1Career) as never,
    }),
  ]);

  const career = new CareerPrestigeService(h.profileRepo, h.txRepo, undefined, h.db as never);

  // Career Lv.1 alone is NOT valid collateral anymore
  await assert.rejects(() => career.borrowLoan("120@g.us", u1, 2_000_000n, t0), /kolateral/i);

  // Pending wealth tax blocks borrowing even with Lv.2 career
  const stLv2Tax = withPendingWealthTax(
    withCareer(createDefaultRpgState(), { jobId: "kurir", level: 2, shiftsDone: 3 }),
    500_000n,
  );
  const pRef = h.getProfile("120@g.us", u1);
  pRef.rpgState = serializeRpgState(stLv2Tax) as never;
  await assert.rejects(() => career.borrowLoan("120@g.us", u1, 2_000_000n, t0), /tunggakan Pajak Kekayaan/i);

  // Clear tax -> borrow 2jt succeeds
  pRef.rpgState = serializeRpgState(
    withCareer(createDefaultRpgState(), { jobId: "kurir", level: 2, shiftsDone: 3 }),
  ) as never;
  await career.borrowLoan("120@g.us", u1, 2_000_000n, t0);

  // 5 days overdue after 48h tenor -> 5 * 2% = +10% late fee (200rb on 2jt)
  const t5DaysLate = new Date(t0.getTime() + (48 + 5 * 24) * 3_600_000);
  const stWithLoan = parseRpgState(h.getProfile("120@g.us", u1).rpgState);
  assert.ok(stWithLoan.loan);
  const late5 = computeLoanLateFee(stWithLoan.loan, t5DaysLate.getTime());
  assert.equal(late5.overdueDays, 5);
  assert.equal(late5.lateFee, (2_000_000n * BigInt(5 * PINJOL_LATE_FEE_DAILY_PCT)) / 100n);
  assert.equal(getLoanTotalDue(stWithLoan, t5DaysLate.getTime()), 2_500_000n); // 2jt + 300rb + 200rb

  // 40 days overdue -> capped at +50% of principal (1jt)
  const t40DaysLate = new Date(t0.getTime() + (48 + 40 * 24) * 3_600_000);
  const late40 = computeLoanLateFee(stWithLoan.loan, t40DaysLate.getTime());
  assert.equal(late40.lateFee, (2_000_000n * BigInt(PINJOL_LATE_FEE_MAX_PCT)) / 100n);

  // Repay full at 5 days late -> debits Bank first (2.5jt from Bank, 0 from Wallet) with BANK ledger
  const repaid = await career.repayLoan("120@g.us", u1, "all", t5DaysLate);
  assert.equal(repaid.amount, 2_500_000n);
  assert.equal(repaid.bankPaid, 2_500_000n);
  assert.equal(repaid.walletPaid, 0n);
  assert.equal(repaid.totalDebtRemaining, 0n);
  assert.ok(
    h.txLogs.some(
      (l) => l.asset === MemberTransactionAsset.BANK && l.amount === -2_500_000n && l.note === "pinjol_paid_full_bank",
    ),
  );
});

void test("Fase 4.3-4.6: Startup non-instant + 10% corp tax + 4-cycle stacking, Career promote requires shifts, Property 72h, NetWorth no double-count + inventory", async () => {
  const t0 = new Date("2026-12-01T05:00:00Z");
  const u1 = "628111@s.whatsapp.net";
  let initState = withItemDelta(createDefaultRpgState(), "berlian", 10); // 10 * 125rb = 1.25jt
  initState = withCrateDelta(initState, "legendary", 2); // 2 * 2.2jt = 4.4jt -> total inventory = 5.65jt
  initState = withPendingWealthTax(initState, 650_000n);

  const h = makeMultiHarness(
    [
      buildMemberProfile({
        id: "p1",
        groupJid: "120@g.us",
        userJid: u1,
        level: 60,
        moneyBalance: 100_000_000n,
        bankBalance: 50_000_000n,
        createdAt: new Date(t0.getTime() - 48 * 3_600_000),
        rpgState: serializeRpgState(initState) as never,
      }),
    ],
    10_000_000n,
  );
  const expansion = new RpgExpansionService(h.profileRepo, h.txRepo, undefined, undefined, h.db as never);
  const career = new CareerPrestigeService(h.profileRepo, h.txRepo, expansion, h.db as never);

  // Career promote blocked with 0 shifts (needs 3)
  await career.applyCareer("120@g.us", u1, "kurir");
  await assert.rejects(() => career.promoteCareer("120@g.us", u1), /3 shift/);

  // Startup creation sets lastDividendAt = t0 (no instant claim!)
  await career.createStartup("120@g.us", u1, "PT Realistis", t0);
  await assert.rejects(() => career.claimDividend("120@g.us", u1, t0), /baru bisa ditarik/);

  // After 5 cycles (90h), capped at STARTUP_DIVIDEND_MAX_CYCLES (4 cycles = 72h) & 10% corp tax -> Kas Negara
  const t90h = new Date(t0.getTime() + 5 * STARTUP_DIVIDEND_COOLDOWN_MS);
  const treasuryBefore = h.getTreasury();
  const div = await career.claimDividend("120@g.us", u1, t90h);
  assert.equal(div.cyclesClaimed, STARTUP_DIVIDEND_MAX_CYCLES);
  const expectedTax = (div.dividendGross * BigInt(STARTUP_CORPORATE_TAX_PERCENT)) / 100n;
  assert.equal(div.corporateTax, expectedTax);
  assert.ok(h.getTreasury() >= treasuryBefore + expectedTax);

  // Net Worth includes inventoryValue (5.65jt) & subtracts pendingWealthTax, AND getAssetSummary has ZERO double-count!
  const profNow = h.getProfile("120@g.us", u1);
  const nw = computeMemberNetWorthBreakdown(profNow, t90h);
  assert.equal(nw.inventoryValue, 5_650_000n);
  const summary = await career.getAssetSummary("120@g.us", u1, t90h);
  assert.equal(summary.startupValuation, nw.startupValuation);
  assert.equal(summary.grossAssets, nw.grossAssets);
  assert.equal(summary.netWorth, nw.netWorth);

  // Property stacks up to 72h (3 days)
  assert.equal(PROPERTY_MAX_ACCUMULATION_HOURS, 72);
  await expansion.buyProperty("120@g.us", u1, "warung", 1, t90h);
  const tPlus72h = new Date(t90h.getTime() + 72 * 3_600_000);
  const ov = await expansion.getPropertiesOverview("120@g.us", u1, tPlus72h);
  assert.equal(ov.pendingHarvest, 5_600n * 72n);
});

void test("Fase 4.7: .bansos uses single 00:00 WIB daily reset & checks full Net Worth for poverty bonus", async () => {
  const uPoor = "628111@s.whatsapp.net";
  const uHiddenRich = "628222@s.whatsapp.net";
  // Hidden rich: 0 cash, 0 bank, but holds 2 legendary crates (4.4jt Net Worth >= 2jt threshold!)
  const richState = withCrateDelta(createDefaultRpgState(), "legendary", 2);

  const h = makeMultiHarness(
    [
      buildMemberProfile({
        id: "poor",
        groupJid: "120@g.us",
        userJid: uPoor,
        moneyBalance: 100_000n,
        bankBalance: 0n,
      }),
      buildMemberProfile({
        id: "rich",
        groupJid: "120@g.us",
        userJid: uHiddenRich,
        moneyBalance: 0n,
        bankBalance: 0n,
        rpgState: serializeRpgState(richState) as never,
      }),
    ],
    20_000_000n,
  );

  const econ = new RpgEconomyService(
    h.profileRepo,
    h.txRepo,
    { intBetween: (min) => min, chance: () => false },
    h.db as never,
  );

  // 23:30 WIB on Dec 26 -> claim succeeds for uPoor with poverty bonus
  const lateNight = new Date("2026-12-26T16:30:00Z"); // 23:30 WIB
  const b1 = await econ.claimBansos("120@g.us", uPoor, lateNight);
  assert.equal(b1.povertyBonus, true);
  assert.equal(b1.moneyGained, 100_000n);

  // 1 hour later (00:30 WIB on Dec 27) -> NEW WIB day -> succeeds immediately (no conflicting 18h rolling lock!)
  const afterMidnight = new Date("2026-12-26T17:30:00Z"); // 00:30 WIB next day
  const b2 = await econ.claimBansos("120@g.us", uPoor, afterMidnight);
  assert.equal(b2.povertyBonus, true);

  // Hidden rich (0 cash but 4.4jt crates) gets NO poverty bonus (and if top-1, blocked as Top sultan!)
  await assert.rejects(() => econ.claimBansos("120@g.us", uHiddenRich, afterMidnight), /Top 1 Sultan/);
});
