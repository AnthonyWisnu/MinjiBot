import assert from "node:assert/strict";
import test from "node:test";
import { MemberTransactionAsset, type GroupMemberProfile, type TenantGroup } from "@prisma/client";

import { CareerPrestigeService } from "../src/services/rpg/careerPrestige.service";
import {
  computeJailBailCost,
  computeUgdReleaseCost,
  INSURANCE_MAP,
} from "../src/services/rpg/careerPrestigeCatalog";
import {
  assertNotInJail,
  assertNotInUgd,
  assertPlayerFree,
} from "../src/services/rpg/economy/playerStatus.guard";
import { RpgExpansionService } from "../src/services/rpg/rpgExpansion.service";
import {
  createDefaultRpgState,
  serializeRpgState,
  withJailUntil,
  withUgdUntil,
} from "../src/services/rpg/rpgState";
import { buildMemberProfile, buildTenantGroup } from "./helpers/factories";

function makeCareerHarness(initialProfile: GroupMemberProfile, initialTreasury = 10_000_000n) {
  let profile = { ...initialProfile };
  let tenant: TenantGroup = buildTenantGroup({
    groupJid: profile.groupJid,
    treasuryBalance: initialTreasury,
  });
  const txLogs: { asset: MemberTransactionAsset; amount: bigint; note?: string }[] = [];

  const applyUpdate = (data: Record<string, unknown>) => {
    const next = { ...profile };
    const mOp = data.moneyBalance as { increment?: bigint; decrement?: bigint } | bigint | undefined;
    if (typeof mOp === "bigint") next.moneyBalance = mOp;
    else if (mOp && typeof mOp === "object") {
      if (mOp.increment) next.moneyBalance += mOp.increment;
      if (mOp.decrement) next.moneyBalance -= mOp.decrement;
    }
    const bOp = data.bankBalance as { increment?: bigint; decrement?: bigint } | bigint | undefined;
    if (typeof bOp === "bigint") next.bankBalance = bOp;
    else if (bOp && typeof bOp === "object") {
      if (bOp.increment) next.bankBalance += bOp.increment;
      if (bOp.decrement) next.bankBalance -= bOp.decrement;
    }
    if ("rpgState" in data) {
      next.rpgState = data.rpgState as GroupMemberProfile["rpgState"];
    }
    profile = next;
    return { ...profile };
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
        if (where.moneyBalance?.gte !== undefined && profile.moneyBalance < where.moneyBalance.gte) {
          return { count: 0 };
        }
        if (where.bankBalance?.gte !== undefined && profile.bankBalance < where.bankBalance.gte) {
          return { count: 0 };
        }
        applyUpdate(data);
        return { count: 1 };
      },
      findUniqueOrThrow: async () => Promise.resolve({ ...profile }),
      update: async ({ data }: { data: Record<string, unknown> }) => Promise.resolve(applyUpdate(data)),
    },
  };

  const service = new CareerPrestigeService(
    {
      findOrCreate: async () => Promise.resolve({ ...profile }),
      getPositionByWealth: async () => 1,
    },
    {
      create: async (entry) => {
        txLogs.push({ asset: entry.asset, amount: BigInt(entry.amount), note: entry.note });
        return Promise.resolve({});
      },
    },
    undefined,
    {
      groupMemberProfile: { findMany: async () => Promise.resolve([{ ...profile }]) },
      $transaction: async <T>(fn: (arg: typeof tx) => Promise<T>) => fn(tx),
    },
  );

  return {
    service,
    getProfile: () => profile,
    setProfile: (next: GroupMemberProfile) => {
      profile = next;
    },
    getTreasury: () => tenant.treasuryBalance,
    txLogs,
  };
}

void test("Fase 3: playerStatus.guard enforces jail & UGD centrally", () => {
  const nowMs = Date.parse("2026-12-26T10:00:00+07:00");
  const freeState = createDefaultRpgState();
  assert.doesNotThrow(() => assertPlayerFree(freeState, nowMs, "berdagang"));

  const jailedState = withJailUntil(freeState, nowMs + 600_000);
  assert.throws(() => assertNotInJail(jailedState, nowMs, "membeli saham"), /penjara/i);
  assert.throws(() => assertPlayerFree(jailedState, nowMs, "membeli saham"), /bebaspenjara/i);

  const ugdState = withUgdUntil(freeState, nowMs + 300_000);
  assert.throws(() => assertNotInUgd(ugdState, nowMs, "bermain kasino"), /UGD/i);
  assert.throws(() => assertPlayerFree(ugdState, nowMs, "bermain kasino"), /bebasugd/i);
});

void test("Fase 3: retroactive insurance purchase blocked during Jail/UGD & 50% premium goes to Kas Negara", async () => {
  const now = new Date("2026-12-26T10:00:00+07:00");
  const nowMs = now.getTime();
  const jailedState = withJailUntil(createDefaultRpgState(), nowMs + 600_000);
  const h = makeCareerHarness(
    buildMemberProfile({
      id: "p_ins",
      groupJid: "120@g.us",
      userJid: "6281@s.whatsapp.net",
      moneyBalance: 50_000_000n,
      rpgState: serializeRpgState(jailedState) as never,
    }),
    10_000_000n,
  );

  // Retroactive pengacara while in jail -> blocked
  await assert.rejects(
    () => h.service.buyInsurance("120@g.us", "6281@s.whatsapp.net", "pengacara", now),
    /di penjara/i,
  );
  await assert.rejects(
    () => h.service.buyAllInsurances("120@g.us", "6281@s.whatsapp.net", now),
    /di penjara/i,
  );

  // Retroactive bpjs while in UGD -> blocked
  const ugdState = withUgdUntil(createDefaultRpgState(), nowMs + 600_000);
  h.setProfile({ ...h.getProfile(), rpgState: serializeRpgState(ugdState) as never });
  await assert.rejects(
    () => h.service.buyInsurance("120@g.us", "6281@s.whatsapp.net", "bpjs", now),
    /UGD/i,
  );
  await assert.rejects(
    () => h.service.buyAllInsurances("120@g.us", "6281@s.whatsapp.net", now),
    /UGD/i,
  );

  // Buying when free succeeds and sends 50% of premium to Kas Negara
  h.setProfile({ ...h.getProfile(), rpgState: serializeRpgState(createDefaultRpgState()) as never });
  const bpjsPrice = INSURANCE_MAP.get("bpjs")!.price;
  assert.equal(bpjsPrice, 3_500_000n);
  await h.service.buyInsurance("120@g.us", "6281@s.whatsapp.net", "bpjs", now);
  assert.equal(h.getTreasury(), 10_000_000n + bpjsPrice / 2n);
});

void test("Fase 3: Jail & UGD release route 100% fee to Kas Negara and use elevated realistic tariffs", async () => {
  const now = new Date("2026-12-26T10:00:00+07:00");
  const nowMs = now.getTime();
  const st = withUgdUntil(withJailUntil(createDefaultRpgState(), nowMs + 15 * 60_000), nowMs + 15 * 60_000);
  st.hp = 10;

  const expectedJailCost = computeJailBailCost(15 * 60_000);
  const expectedUgdCost = computeUgdReleaseCost(15 * 60_000);
  assert.equal(expectedJailCost, 5_750_000n);
  assert.equal(expectedUgdCost, 3_250_000n);

  const h = makeCareerHarness(
    buildMemberProfile({
      id: "p_rel",
      groupJid: "120@g.us",
      userJid: "6281@s.whatsapp.net",
      moneyBalance: 2_000_000n,
      bankBalance: 10_000_000n,
      rpgState: serializeRpgState(st) as never,
    }),
    5_000_000n,
  );

  const jailRes = await h.service.releaseFromJail("120@g.us", "6281@s.whatsapp.net", now);
  assert.equal(jailRes.costPaid, expectedJailCost);
  assert.equal(h.getTreasury(), 5_000_000n + expectedJailCost);
  assert.ok(
    h.txLogs.some((l) => l.note === "jail_bail_bank_autodebit" && l.asset === MemberTransactionAsset.BANK),
  );

  const ugdRes = await h.service.releaseFromUgd("120@g.us", "6281@s.whatsapp.net", now);
  assert.equal(ugdRes.costPaid, expectedUgdCost);
  assert.equal(h.getTreasury(), 5_000_000n + expectedJailCost + expectedUgdCost);
  assert.ok(
    h.txLogs.some((l) => l.note === "ugd_vip_release_bank_autodebit" && l.asset === MemberTransactionAsset.BANK),
  );
});

void test("Fase 3: Jailed player cannot trade stocks/properties or borrow loan, but can still repay loan", async () => {
  const now = new Date("2026-12-26T10:00:00+07:00");
  const nowMs = now.getTime();
  const jailedWithLoan = {
    ...withJailUntil(createDefaultRpgState(), nowMs + 600_000),
    loan: {
      principal: "1000000",
      interest: "150000",
      borrowedAt: nowMs - 3_600_000,
      dueAt: nowMs + 48 * 3_600_000,
    },
  };
  const prof = buildMemberProfile({
    id: "p_jailed",
    groupJid: "120@g.us",
    userJid: "6281@s.whatsapp.net",
    level: 20,
    moneyBalance: 10_000_000n,
    bankBalance: 10_000_000n,
    createdAt: new Date(nowMs - 48 * 3_600_000),
    rpgState: serializeRpgState(jailedWithLoan) as never,
  });

  // Expansion: buyStock blocked while jailed
  const exp = new RpgExpansionService(
    { findOrCreate: async () => Promise.resolve(prof) },
    { create: async () => Promise.resolve({}) },
    undefined,
    undefined,
    { $transaction: async <T>(fn: (tx: never) => Promise<T>) => fn({} as never) },
  );
  await assert.rejects(() => exp.buyStock("120@g.us", "6281@s.whatsapp.net", "BBCA", 1, now), /penjara/i);

  // Career: borrowLoan blocked while jailed, repayLoan allowed while jailed
  const h = makeCareerHarness(prof);
  await assert.rejects(() => h.service.borrowLoan("120@g.us", "6281@s.whatsapp.net", 1_000_000n, now), /penjara/i);
  const repaid = await h.service.repayLoan("120@g.us", "6281@s.whatsapp.net", "all");
  assert.equal(repaid.totalDebtRemaining, 0n);
});
