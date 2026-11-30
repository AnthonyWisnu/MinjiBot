import assert from "node:assert/strict";
import test from "node:test";
import type { GroupMemberProfile, TenantGroup } from "@prisma/client";
import { TenantStatus } from "@prisma/client";

import { commandRouter } from "../src/commands";
import { LeaderboardService } from "../src/services/member/leaderboard.service";
import { DailyClaimService } from "../src/services/member/dailyClaim.service";
import { ArenaGiveawayShopService } from "../src/services/rpg/arenaGiveawayShop.service";
import {
  AUTO_WEALTH_TAX_THRESHOLD,
  computeAutoWealthTax,
  resolveAutoWealthTaxBps,
} from "../src/services/rpg/autoWealthTax";
import { CareerPrestigeService } from "../src/services/rpg/careerPrestige.service";
import {
  createDefaultRpgState,
  getPendingWealthTax,
  parseRpgState,
  serializeRpgState,
  withDeposito,
  withPropertyDelta,
  withPropertyHarvestAt,
  withStartup,
} from "../src/services/rpg/rpgState";
import {
  computeMemberNetWorthBreakdown,
  rankProfilesByNetWorth,
  selectNonTop10NetWorthCandidates,
} from "../src/services/rpg/netWorth";
import { PROPERTY_MAP } from "../src/services/rpg/rpgExpansionCatalog";
import { RpgExpansionService } from "../src/services/rpg/rpgExpansion.service";
import { DEFAULT_GROUP_TREASURY, RpgEconomyService } from "../src/services/rpg/rpgEconomy.service";
import { PoliticsClanAnalyticsService } from "../src/services/rpg/politicsClanAnalytics.service";

const GROUP_JID = "120363999000@g.us";

function must<T>(val: T | undefined, label = "Expected value to be defined"): T {
  assert.ok(val !== undefined, label);
  return val;
}

function buildProfile(
  overrides: Partial<GroupMemberProfile> & { userJid: string },
): GroupMemberProfile {
  const now = new Date("2026-11-29T03:00:00.000Z");
  return {
    id: `prof-${overrides.userJid}`,
    groupJid: GROUP_JID,
    userJid: overrides.userJid,
    pointsBalance: 100,
    limitBalance: 100,
    reservedLimit: 0,
    experience: 1_000,
    level: 5,
    moneyBalance: 1_000_000n,
    bankBalance: 0n,
    totalMoneyEarned: 1_000_000n,
    totalPointsEarned: 100,
    totalLimitsEarned: 100,
    totalGamesPlayed: 0,
    totalGamesWon: 0,
    currentStreak: 0,
    longestStreak: 0,
    lastDailyClaimAt: null,
    lastWeeklyClaimAt: null,
    lastMonthlyClaimAt: null,
    rpgState: serializeRpgState(createDefaultRpgState()) as GroupMemberProfile["rpgState"],
    partnerJid: null,
    partnerSince: null,
    messageCount: 10,
    lastActiveAt: now,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function createUnifiedEconomyHarness(
  initialProfiles: GroupMemberProfile[],
  treasuryInit = DEFAULT_GROUP_TREASURY,
) {
  const profiles = new Map<string, GroupMemberProfile>(
    initialProfiles.map((p) => [`${p.groupJid}:${p.userJid}`, { ...p }]),
  );
  const firstProfile = initialProfiles[0];
  let tenant: TenantGroup = {
    id: "t-1",
    groupJid: GROUP_JID,
    tenantCode: "MNJ-TEST",
    name: "Test Group",
    status: TenantStatus.ACTIVE,
    isBlocked: false,
    ownerJid: firstProfile ? firstProfile.userJid : "6281000@s.whatsapp.net",
    expiresAt: new Date("2027-01-01T00:00:00Z"),
    treasuryBalance: treasuryInit,
    groupEventState: null as TenantGroup["groupEventState"],
    createdAt: new Date(),
    updatedAt: new Date(),
  } as TenantGroup;
  const ledger: { userJid: string; amount: bigint; type: string; note?: string }[] = [];

  const findById = (id: string): GroupMemberProfile => {
    for (const p of profiles.values()) {
      if (p.id === id) return p;
    }
    throw new Error(`Profile not found: ${id}`);
  };

  const applyNumField = (cur: bigint, patch: unknown): bigint => {
    if (typeof patch === "bigint") return patch;
    if (patch && typeof patch === "object") {
      const op = patch as { increment?: bigint; decrement?: bigint };
      if (op.increment !== undefined) return cur + op.increment;
      if (op.decrement !== undefined) return cur - op.decrement;
    }
    return cur;
  };

  const applyIntField = (cur: number, patch: unknown): number => {
    if (typeof patch === "number") return patch;
    if (patch && typeof patch === "object") {
      const op = patch as { increment?: number; decrement?: number };
      if (op.increment !== undefined) return cur + op.increment;
      if (op.decrement !== undefined) return cur - op.decrement;
    }
    return cur;
  };

  const applyUpdate = (
    p: GroupMemberProfile,
    data: Record<string, unknown>,
  ): GroupMemberProfile => {
    const updated: GroupMemberProfile = {
      ...p,
      moneyBalance: applyNumField(p.moneyBalance, data.moneyBalance),
      bankBalance: applyNumField(p.bankBalance, data.bankBalance),
      totalMoneyEarned: applyNumField(p.totalMoneyEarned, data.totalMoneyEarned),
      pointsBalance: applyIntField(p.pointsBalance, data.pointsBalance),
      totalPointsEarned: applyIntField(p.totalPointsEarned, data.totalPointsEarned),
      limitBalance: applyIntField(p.limitBalance, data.limitBalance),
      totalLimitsEarned: applyIntField(p.totalLimitsEarned, data.totalLimitsEarned),
      experience: applyIntField(p.experience, data.experience),
      currentStreak: applyIntField(p.currentStreak, data.currentStreak),
      longestStreak: applyIntField(p.longestStreak, data.longestStreak),
      lastDailyClaimAt:
        data.lastDailyClaimAt instanceof Date ? data.lastDailyClaimAt : p.lastDailyClaimAt,
      rpgState:
        data.rpgState !== undefined
          ? data.rpgState
          : p.rpgState,
    };
    profiles.set(`${p.groupJid}:${p.userJid}`, updated);
    return { ...updated };
  };

  const profileRepo = {
    findOrCreate: (groupJid: string, userJid: string): Promise<GroupMemberProfile> => {
      const key = `${groupJid}:${userJid}`;
      const existing = profiles.get(key);
      if (existing) return Promise.resolve({ ...existing });
      const created = buildProfile({ groupJid, userJid });
      profiles.set(key, created);
      return Promise.resolve({ ...created });
    },
    findByGroupAndUser: (groupJid: string, userJid: string): Promise<GroupMemberProfile | null> => {
      const found = profiles.get(`${groupJid}:${userJid}`);
      return Promise.resolve(found ? { ...found } : null);
    },
    findById: (id: string): Promise<GroupMemberProfile | null> => {
      for (const p of profiles.values()) {
        if (p.id === id) return Promise.resolve({ ...p });
      }
      return Promise.resolve(null);
    },
    listAllByGroup: (groupJid: string): Promise<GroupMemberProfile[]> =>
      Promise.resolve(
        Array.from(profiles.values())
          .filter((p) => p.groupJid === groupJid)
          .map((p) => ({ ...p })),
      ),
    listRecentActiveProfiles: (
      groupJid: string,
      excludeUserJid: string,
      limit = 15,
    ): Promise<GroupMemberProfile[]> =>
      Promise.resolve(
        Array.from(profiles.values())
          .filter((p) => p.groupJid === groupJid && p.userJid !== excludeUserJid)
          .slice(0, limit)
          .map((p) => ({ ...p })),
      ),
    listByGroupAndUsers: (groupJid: string, userJids: string[]): Promise<GroupMemberProfile[]> =>
      Promise.resolve(
        Array.from(profiles.values()).filter(
          (p) => p.groupJid === groupJid && userJids.includes(p.userJid),
        ),
      ),
    listTopByWealth: (groupJid: string, limit = 10): Promise<GroupMemberProfile[]> =>
      Promise.resolve(
        Array.from(profiles.values())
          .filter((p) => p.groupJid === groupJid)
          .sort((a, b) =>
            b.moneyBalance + b.bankBalance > a.moneyBalance + a.bankBalance ? 1 : -1,
          )
          .slice(0, limit),
      ),
    getPositionByWealth: (): Promise<number> => Promise.resolve(1),
    getPositionByExperience: (): Promise<number> => Promise.resolve(1),
    getPositionByLevel: (): Promise<number> => Promise.resolve(1),
    listTopByExperience: (): Promise<GroupMemberProfile[]> => Promise.resolve([]),
    listTopByPoints: (): Promise<GroupMemberProfile[]> => Promise.resolve([]),
    listTopByLevel: (): Promise<GroupMemberProfile[]> => Promise.resolve([]),
    listTopByGamesWon: (): Promise<GroupMemberProfile[]> => Promise.resolve([]),
    listTopByDonated: (): Promise<{ profile: GroupMemberProfile; totalDonated: bigint }[]> =>
      Promise.resolve([]),
    listTopByStreak: (): Promise<GroupMemberProfile[]> => Promise.resolve([]),
  };

  const txRepo = {
    create: (data: {
      userJid: string;
      amount: number | bigint;
      type: string;
      note?: string;
    }): Promise<Record<string, never>> => {
      ledger.push({
        userJid: data.userJid,
        amount: BigInt(data.amount),
        type: data.type,
        note: data.note,
      });
      return Promise.resolve({});
    },
    listByProfile: (): Promise<never[]> => Promise.resolve([]),
  };

  const db = {
    $transaction: async <T>(fn: (tx: never) => Promise<T>): Promise<T> =>
      fn({
        groupMemberProfile: {
          findUniqueOrThrow: (args: { where: { id: string } }) =>
            Promise.resolve({ ...findById(args.where.id) }),
          findMany: (args: { where: { groupJid: string } }) =>
            profileRepo.listAllByGroup(args.where.groupJid),
          update: (args: { where: { id: string }; data: Record<string, unknown> }) => {
            const p = findById(args.where.id);
            return Promise.resolve(applyUpdate(p, args.data));
          },
          updateMany: (args: {
            where: {
              id?: string;
              moneyBalance?: { gte?: bigint };
              bankBalance?: { gte?: bigint };
            };
            data: Record<string, unknown>;
          }) => {
            if (!args.where.id) return Promise.resolve({ count: 0 });
            const p = findById(args.where.id);
            if (
              args.where.moneyBalance?.gte !== undefined &&
              p.moneyBalance < args.where.moneyBalance.gte
            ) {
              return Promise.resolve({ count: 0 });
            }
            if (
              args.where.bankBalance?.gte !== undefined &&
              p.bankBalance < args.where.bankBalance.gte
            ) {
              return Promise.resolve({ count: 0 });
            }
            applyUpdate(p, args.data);
            return Promise.resolve({ count: 1 });
          },
        },
        tenantGroup: {
          findUnique: () => Promise.resolve({ ...tenant }),
          update: (args: { data: Record<string, unknown> }) => {
            const nextTreasury = args.data.treasuryBalance;
            if (typeof nextTreasury === "bigint") {
              tenant = { ...tenant, treasuryBalance: nextTreasury };
            } else if (nextTreasury && typeof nextTreasury === "object") {
              const op = nextTreasury as { decrement?: bigint; increment?: bigint };
              if (op.decrement !== undefined) {
                tenant = { ...tenant, treasuryBalance: tenant.treasuryBalance - op.decrement };
              }
              if (op.increment !== undefined) {
                tenant = { ...tenant, treasuryBalance: tenant.treasuryBalance + op.increment };
              }
            }
            if (args.data.groupEventState !== undefined) {
              tenant = {
                ...tenant,
                groupEventState: args.data.groupEventState,
              };
            }
            return Promise.resolve({ ...tenant });
          },
          updateMany: (args: {
            where: { treasuryBalance?: { gte?: bigint } };
            data: Record<string, unknown>;
          }) => {
            if (
              args.where.treasuryBalance?.gte !== undefined &&
              tenant.treasuryBalance < args.where.treasuryBalance.gte
            ) {
              return Promise.resolve({ count: 0 });
            }
            const nextTreasury = args.data.treasuryBalance;
            if (nextTreasury && typeof nextTreasury === "object") {
              const op = nextTreasury as { decrement?: bigint };
              if (op.decrement !== undefined) {
                tenant = { ...tenant, treasuryBalance: tenant.treasuryBalance - op.decrement };
              }
            }
            return Promise.resolve({ count: 1 });
          },
        },
        groupMemberTransaction: {
          createMany: async (args: {
            data: { userJid: string; amount: number | bigint; type: string; note?: string }[];
          }) => {
            for (const row of args.data) {
              await txRepo.create(row);
            }
            return { count: args.data.length };
          },
        },
      } as never),
    tenantGroup: {
      findUnique: () => Promise.resolve({ ...tenant }),
      update: (args: { data: Record<string, unknown> }) => {
        if (args.data.groupEventState !== undefined) {
          tenant = {
            ...tenant,
            groupEventState: args.data.groupEventState,
          };
        }
        return Promise.resolve({ ...tenant });
      },
    },
  };

  return {
    profiles,
    profileRepo,
    txRepo,
    ledger,
    db,
    getTenant: () => tenant,
  };
}

void test("Fase 1: Net Worth leaderboard & .topnetworth/.top networth commands rank full assets accurately", async () => {
  assert.equal(commandRouter.has("topnetworth"), true);
  assert.equal(commandRouter.has("topaset"), true);
  assert.equal(commandRouter.has("top"), true);

  let stateA = createDefaultRpgState();
  stateA = withPropertyDelta(stateA, "pulau", 1);
  const stateB = createDefaultRpgState();

  const pA = buildProfile({
    userJid: "628111@s.whatsapp.net",
    moneyBalance: 5_000_000n,
    bankBalance: 0n,
    rpgState: serializeRpgState(stateA) as GroupMemberProfile["rpgState"],
  });
  const pB = buildProfile({
    userJid: "628222@s.whatsapp.net",
    moneyBalance: 100_000_000n,
    bankBalance: 0n,
    rpgState: serializeRpgState(stateB) as GroupMemberProfile["rpgState"],
  });

  const lb = new LeaderboardService({
    listTopByExperience: () => Promise.resolve([]),
    listTopByPoints: () => Promise.resolve([]),
    getPositionByExperience: () => Promise.resolve(1),
    getPositionByPoints: () => Promise.resolve(1),
    listAllByGroup: () => Promise.resolve([pB, pA]),
  });

  const res = await lb.getTopNetWorth(GROUP_JID, "628222@s.whatsapp.net");
  const top1 = must(res.entries[0]);
  const top2 = must(res.entries[1]);
  assert.equal(top1.userJid, "628111@s.whatsapp.net");
  assert.equal(top2.userJid, "628222@s.whatsapp.net");
  const pulauPrice = PROPERTY_MAP.get("pulau")?.price ?? 0n;
  assert.equal(top1.value, 5_000_000n + pulauPrice);
});

void test("Fase 1: Reworked .sedekah distributes randomly to Non-Top-10 Net Worth only and keeps treasury unchanged", async () => {
  const list: GroupMemberProfile[] = [];
  for (let i = 1; i <= 14; i += 1) {
    const jid = `6280000${String(i).padStart(3, "0")}@s.whatsapp.net`;
    const isTop10 = i <= 10;
    list.push(
      buildProfile({
        userJid: jid,
        moneyBalance: isTop10 ? BigInt(20 - i) * 1_000_000_000n : BigInt(15 - i) * 500_000n,
        messageCount: 25,
      }),
    );
  }

  const h = createUnifiedEconomyHarness(list, 20_000_000_000_000n);
  const arena = new ArenaGiveawayShopService(
    h.profileRepo,
    h.txRepo,
    { intBetween: (min) => min, chance: () => false },
    h.db,
  );

  const donorJid = must(list[0]).userJid;
  const sedekah = await arena.donateToTreasury(GROUP_JID, donorJid, 10_000_000n, 1_000_000);
  assert.equal(sedekah.amountDonated, 10_000_000n);
  assert.equal(sedekah.distributedTotal, 10_000_000n);
  assert.equal(sedekah.usedSmallGroupFallback, false);
  assert.equal(h.getTenant().treasuryBalance, 20_000_000_000_000n);

  const nonTop10Jids = new Set(list.slice(10).map((p) => p.userJid));
  assert.ok(sedekah.recipients.length >= 1);
  for (const r of sedekah.recipients) {
    assert.equal(nonTop10Jids.has(r.userJid), true);
  }

  const smallList = list.slice(0, 8);
  const sel = selectNonTop10NetWorthCandidates(smallList, [donorJid]);
  assert.equal(sel.usedSmallGroupFallback, true);
  assert.ok(sel.candidates.length > 0);
  assert.ok(sel.candidates.every((c) => c.rank > 4 && c.profile.userJid !== donorJid));

  // Sedekah 200 juta dengan >10 kandidat non-Top-10 (walau cuma 1 yang pernah chat messageCount>0)
  // wajib membagikan penuh ke 10 penerima acak (bukan 1 orang saja).
  const bigList: GroupMemberProfile[] = [];
  for (let i = 1; i <= 22; i += 1) {
    const jid = `6285550${String(i).padStart(3, "0")}@s.whatsapp.net`;
    const isTop10 = i <= 10;
    bigList.push(
      buildProfile({
        userJid: jid,
        moneyBalance: isTop10 ? BigInt(30 - i) * 1_000_000_000n : 500_000n,
        messageCount: i === 11 ? 50 : isTop10 ? 100 : 0, // hanya 1 non-Top-10 yang aktif chat
      }),
    );
  }
  const hBig = createUnifiedEconomyHarness(bigList, 20_000_000_000_000n);
  const arenaBig = new ArenaGiveawayShopService(
    hBig.profileRepo,
    hBig.txRepo,
    { intBetween: (min) => min, chance: () => false },
    hBig.db,
  );
  const donorBig = must(bigList[0]).userJid;
  const bigSedekah = await arenaBig.donateToTreasury(GROUP_JID, donorBig, 200_000_000n, 2_000_000);
  assert.equal(bigSedekah.amountDonated, 200_000_000n);
  assert.equal(bigSedekah.distributedTotal, 200_000_000n);
  assert.equal(bigSedekah.recipients.length, 10);
});

void test("Fase 1: .bansos & .danarakyat drain Treasury daily WIB only for Non-Top-10 Net Worth (anti-spam)", async () => {
  assert.equal(commandRouter.has("danarakyat"), true);

  const list: GroupMemberProfile[] = [];
  for (let i = 1; i <= 14; i += 1) {
    const jid = `6281110${String(i).padStart(3, "0")}@s.whatsapp.net`;
    list.push(
      buildProfile({
        userJid: jid,
        level: 20,
        experience: 5_000,
        moneyBalance: i <= 10 ? BigInt(20 - i) * 500_000_000n : 500_000n,
        messageCount: 15,
      }),
    );
  }

  const treasuryInit = 20_000_000_000_000n;
  const h = createUnifiedEconomyHarness(list, treasuryInit);
  const economy = new RpgEconomyService(
    h.profileRepo,
    h.txRepo,
    { intBetween: (min) => min, chance: () => false },
    h.db,
  );
  const politics = new PoliticsClanAnalyticsService(
    h.profileRepo,
    h.txRepo,
    {} as never,
    {} as never,
    { intBetween: (min) => min, chance: () => false },
    h.db,
  );

  const day1Morning = new Date("2026-11-29T01:00:00.000Z"); // 08:00 WIB
  const day1Night = new Date("2026-11-29T16:30:00.000Z"); // 23:30 WIB (same WIB day!)
  const day2Morning = new Date("2026-11-29T17:30:00.000Z"); // 00:30 WIB next day

  const presJid = must(list[0]).userJid;
  const voterJid = must(list[1]).userJid;
  const poorJid = must(list[11]).userJid;

  await assert.rejects(() => economy.claimBansos(GROUP_JID, presJid, day1Morning), /Top 10/i);

  const b1 = await economy.claimBansos(GROUP_JID, poorJid, day1Morning);
  assert.equal(b1.moneyGained, 1_200_000n);
  assert.equal(h.getTenant().treasuryBalance, treasuryInit - 1_200_000n);

  await assert.rejects(
    () => economy.claimBansos(GROUP_JID, poorJid, day1Night),
    /sudah ambil bansos hari ini/i,
  );

  await politics.inspectOrStartElection(GROUP_JID, presJid, day1Morning);
  await politics.registerCandidate(GROUP_JID, presJid, "Bantu Rakyat", day1Morning);
  await politics.castVote(GROUP_JID, voterJid, presJid, day1Morning);
  await politics.finalizeElection(GROUP_JID, true, day1Morning);

  const treasuryBeforeDana = h.getTenant().treasuryBalance;
  const dr = await politics.distributePeopleSubsidy(GROUP_JID, presJid, 80_000_000n, day1Morning);
  assert.equal(dr.recipients.length, 4);
  assert.equal(dr.perMember, 20_000_000n);
  assert.equal(dr.distributedTotal, 80_000_000n);
  assert.equal(h.getTenant().treasuryBalance, treasuryBeforeDana - 80_000_000n);

  await assert.rejects(
    () => politics.distributePeopleSubsidy(GROUP_JID, presJid, 40_000_000n, day1Night),
    /sudah dicairkan/i,
  );
  const dr2 = await politics.distributePeopleSubsidy(GROUP_JID, presJid, 40_000_000n, day2Morning);
  assert.equal(dr2.distributedTotal, 40_000_000n);
});

void test("Fase 1 + Fase 4: Net Worth progressive tax (0.15%-0.25%, cap Rp 1M/hari) debits Bank -> Dompet -> Deposito -> pendingWealthTax settled on .panen/.dividen", async () => {
  assert.equal(resolveAutoWealthTaxBps(AUTO_WEALTH_TAX_THRESHOLD), 0n);
  assert.equal(resolveAutoWealthTaxBps(8_000_000_000n), 15n);
  assert.equal(resolveAutoWealthTaxBps(25_000_000_000n), 20n);
  assert.equal(resolveAutoWealthTaxBps(60_000_000_000n), 25n);
  assert.equal(computeAutoWealthTax(4_000_000_000n), 3_000_000n);
  assert.equal(computeAutoWealthTax(20_000_000_000n), 36_000_000n);
  assert.equal(computeAutoWealthTax(60_000_000_000n), 145_000_000n);
  assert.equal(computeAutoWealthTax(150_000_000_000n), 370_000_000n);
  assert.equal(computeAutoWealthTax(500_000_000_000n), 1_000_000_000n);

  const day1 = new Date("2026-11-29T03:00:00.000Z"); // 10:00 WIB
  const day1Plus2h = new Date(day1.getTime() + 2 * 60 * 60 * 1000);

  let stateSultan = createDefaultRpgState();
  stateSultan = withPropertyDelta(stateSultan, "warung", 2);
  stateSultan = withPropertyHarvestAt(stateSultan, day1.getTime());
  stateSultan = {
    ...stateSultan,
    crypto: { ...stateSultan.crypto, BTC: 200 },
  };
  stateSultan = withDeposito(stateSultan, {
    principal: "5000000",
    depositedAt: day1.getTime(),
    ratePercent: 0.5,
  });
  stateSultan = withStartup(stateSultan, {
    name: "PT Sultan",
    level: 10,
    employees: 50,
    lastDividendAt: 0,
  });

  const sultanProfile = buildProfile({
    userJid: "6281999@s.whatsapp.net",
    level: 70,
    moneyBalance: 0n,
    bankBalance: 10_000_000n,
    rpgState: serializeRpgState(stateSultan) as GroupMemberProfile["rpgState"],
  });
  const list: GroupMemberProfile[] = [sultanProfile];
  for (let i = 2; i <= 12; i += 1) {
    list.push(
      buildProfile({
        userJid: `628100${String(i)}@s.whatsapp.net`,
        level: 20,
        moneyBalance: 3_000_000_000n - BigInt(i) * 100_000_000n,
      }),
    );
  }
  const rank11Jid = must(list[10]).userJid;

  const h = createUnifiedEconomyHarness(list, 1_000_000_000n);
  const dailySvc = new DailyClaimService(
    undefined,
    h.profileRepo,
    { intBetween: (min) => min, chance: () => false },
    h.db,
  );
  const expSvc = new RpgExpansionService(
    h.profileRepo,
    h.txRepo,
    {} as never,
    {} as never,
    h.db,
  );
  const careerSvc = new CareerPrestigeService(h.profileRepo, h.txRepo, expSvc, h.db);

  const daily11 = await dailySvc.claimDaily(GROUP_JID, rank11Jid, day1);
  assert.equal(daily11.autoWealthTaxPaid, 0n);

  const breakdown = computeMemberNetWorthBreakdown(sultanProfile, day1);
  assert.ok(breakdown.netWorth > 10_000_000_000n);
  const treasuryBefore = h.getTenant().treasuryBalance;

  const dailySultan = await dailySvc.claimDaily(GROUP_JID, sultanProfile.userJid, day1);
  const savedAfterDaily = must(h.profiles.get(`${GROUP_JID}:6281999@s.whatsapp.net`));
  const parsedAfterDaily = parseRpgState(savedAfterDaily.rpgState);

  assert.equal(savedAfterDaily.bankBalance, 0n);
  assert.equal(savedAfterDaily.moneyBalance, 0n);
  assert.equal(parsedAfterDaily.deposito, null);
  const pendingBeforeHarvest = getPendingWealthTax(parsedAfterDaily);
  assert.ok(pendingBeforeHarvest > 0n);
  assert.equal(dailySultan.autoWealthTaxPaid, 10_000_000n + dailySultan.moneyGained + 5_000_000n);
  assert.equal(h.getTenant().treasuryBalance, treasuryBefore + dailySultan.autoWealthTaxPaid);

  const treasuryBeforeHarvest = h.getTenant().treasuryBalance;
  const harvest = await expSvc.harvestProperties(GROUP_JID, sultanProfile.userJid, day1Plus2h);
  const savedAfterHarvest = must(h.profiles.get(`${GROUP_JID}:6281999@s.whatsapp.net`));
  const pendingAfterHarvest = getPendingWealthTax(parseRpgState(savedAfterHarvest.rpgState));
  assert.ok(pendingAfterHarvest < pendingBeforeHarvest);
  assert.ok(h.getTenant().treasuryBalance > treasuryBeforeHarvest + harvest.operationalTax);

  await careerSvc.claimDividend(GROUP_JID, sultanProfile.userJid, day1Plus2h);
  const savedAfterDiv = must(h.profiles.get(`${GROUP_JID}:6281999@s.whatsapp.net`));
  const pendingAfterDiv = getPendingWealthTax(parseRpgState(savedAfterDiv.rpgState));
  assert.ok(pendingAfterDiv < pendingAfterHarvest);

  const ranked = rankProfilesByNetWorth(Array.from(h.profiles.values()), day1Plus2h);
  assert.equal(ranked[0]?.profile.userJid, "6281999@s.whatsapp.net");
});

void test("Fase 1: .pajaktop targets Top 10 by Net Worth and includes Deposito principal", async () => {
  const list: GroupMemberProfile[] = [];
  let s1 = createDefaultRpgState();
  s1 = withPropertyDelta(s1, "pulau", 1);
  s1 = withDeposito(s1, {
    principal: "50000000",
    depositedAt: Date.now() - 86_400_000,
    ratePercent: 0.5,
  });
  list.push(
    buildProfile({
      userJid: "62820001@s.whatsapp.net",
      moneyBalance: 10_000_000n,
      bankBalance: 20_000_000n,
      rpgState: serializeRpgState(s1) as GroupMemberProfile["rpgState"],
    }),
  );
  for (let i = 2; i <= 12; i += 1) {
    list.push(
      buildProfile({
        userJid: `628200${String(i).padStart(2, "0")}@s.whatsapp.net`,
        moneyBalance: BigInt(15 - i) * 10_000_000n,
        bankBalance: 0n,
      }),
    );
  }

  const h = createUnifiedEconomyHarness(list, 1_000_000_000n);
  const econ = new RpgEconomyService(h.profileRepo, h.txRepo, undefined, h.db);

  const taxRes = await econ.collectTopWealthTax(GROUP_JID, 10, "6289999@s.whatsapp.net");
  assert.equal(taxRes.taxedMembers.length, 10);
  const first = must(taxRes.taxedMembers[0]);
  assert.equal(first.userJid, "62820001@s.whatsapp.net");
  assert.equal(first.walletTax, 1_000_000n);
  assert.equal(first.bankTax, 2_000_000n);
  assert.equal(first.depositoTax, 5_000_000n);
  assert.equal(first.totalTax, 8_000_000n);

  const savedFirst = must(h.profiles.get(`${GROUP_JID}:62820001@s.whatsapp.net`));
  assert.equal(parseRpgState(savedFirst.rpgState).deposito?.principal, "45000000");
  assert.equal(h.profiles.get(`${GROUP_JID}:62820011@s.whatsapp.net`)?.moneyBalance, 40_000_000n);
});
