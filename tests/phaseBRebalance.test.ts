import assert from "node:assert/strict";
import test from "node:test";
import type { GroupMemberProfile, GroupRedeemCode, TenantGroup } from "@prisma/client";

import { commandRouter } from "../src/commands";
import { PeriodicRewardService, PERIODIC_RANK_MULTIPLIERS } from "../src/services/member/periodicReward.service";
import { WalletBankService } from "../src/services/member/walletBank.service";
import { CareerPrestigeService } from "../src/services/rpg/careerPrestige.service";
import {
  getStartupDividendPayout,
  getStartupUpgradeCost,
  getStartupValuation,
  STARTUP_CREATE_COST,
  STARTUP_MAX_LEVEL,
} from "../src/services/rpg/careerPrestigeCatalog";
import {
  BOUNTY_EXPIRE_REFUND_PERCENT,
  RaidFarmBuffBountyService,
  WORLD_BOSS_CATALOG,
} from "../src/services/rpg/raidFarmBuffBounty.service";
import { SOLO_ENDGAME_BOSS_SPECS } from "../src/services/rpg/rpgCatalog";
import { RpgEconomyService } from "../src/services/rpg/rpgEconomy.service";
import { RpgExpansionService } from "../src/services/rpg/rpgExpansion.service";
import { RpgGroupInteractionService } from "../src/services/rpg/rpgGroupInteraction.service";
import { ArenaGiveawayShopService } from "../src/services/rpg/arenaGiveawayShop.service";
import {
  createDefaultRpgState,
  parseRpgState,
  serializeRpgState,
  withDeposito,
  withInsuranceUntil,
  withLoan,
  withPetState,
  withPrestige,
  withPropertyDelta,
  withPropertyHarvestAt,
  withStartup,
  withStockHolding,
} from "../src/services/rpg/rpgState";
import { toWibDateKey } from "../src/utils/wibDate";
import { buildMemberProfile, buildTenantGroup } from "./helpers/factories";

const GID = "1203630888@g.us";
const U1 = "6282220001@s.whatsapp.net";
const U2 = "6282220002@s.whatsapp.net";

function applyNumericOp(cur: bigint | number, op: unknown): bigint | number {
  if (typeof op === "bigint" || typeof op === "number") return op;
  if (op && typeof op === "object") {
    const rec = op as Record<string, unknown>;
    if ("increment" in rec && rec.increment !== undefined) {
      return typeof cur === "bigint"
        ? cur + BigInt(rec.increment as bigint)
        : cur + Number(rec.increment);
    }
    if ("decrement" in rec && rec.decrement !== undefined) {
      return typeof cur === "bigint"
        ? cur - BigInt(rec.decrement as bigint)
        : cur - Number(rec.decrement);
    }
  }
  return cur;
}

function createPhaseBHarness(
  seeds: Partial<GroupMemberProfile>[],
  opts: { fixedInt?: (min: number, max: number) => number; fixedChance?: boolean } = {},
) {
  const profiles = new Map<string, GroupMemberProfile>();
  const txLogs: {
    userJid: string;
    type: string;
    amount: bigint | number;
    note?: string;
  }[] = [];
  let tenant: TenantGroup = buildTenantGroup({
    groupJid: GID,
    treasuryBalance: 100_000_000n,
  });
  let seq = 1;

  for (const s of seeds) {
    const userJid = s.userJid ?? U1;
    const built = buildMemberProfile({
      id: s.id ?? `pb_${String(seq++)}`,
      groupJid: GID,
      userJid,
      moneyBalance: s.moneyBalance ?? 100_000_000n,
      bankBalance: s.bankBalance ?? 0n,
      pointsBalance: s.pointsBalance ?? 100,
      limitBalance: s.limitBalance ?? 100,
      level: s.level ?? 40,
      experience: s.experience ?? 50_000,
      ...s,
    });
    profiles.set(userJid, built);
  }

  const updateProfile = ({
    where,
    data,
  }: {
    where: Record<string, unknown>;
    data: Record<string, unknown>;
  }) => {
    const target = [...profiles.values()].find((p) => p.id === where.id);
    if (!target) throw new Error("Profile missing");
    const next: GroupMemberProfile = { ...target };
    for (const k of [
      "moneyBalance",
      "bankBalance",
      "totalMoneyEarned",
      "experience",
      "pointsBalance",
      "totalPointsEarned",
      "limitBalance",
      "totalLimitsEarned",
    ] as const) {
      if (k in data) {
        (next as Record<string, unknown>)[k] = applyNumericOp(target[k], data[k]);
      }
    }
    for (const d of ["lastWeeklyClaimAt", "lastMonthlyClaimAt"] as const) {
      if (d in data) {
        (next as Record<string, unknown>)[d] = data[d] as Date | null;
      }
    }
    if ("rpgState" in data) {
      next.rpgState = data.rpgState as GroupMemberProfile["rpgState"];
    }
    profiles.set(next.userJid, next);
    return Promise.resolve({ ...next });
  };

  const tx = {
    groupMemberProfile: {
      update: updateProfile,
      updateMany: async (args: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => {
        const target = [...profiles.values()].find((p) => p.id === args.where.id);
        if (!target) return { count: 0 };
        const minMoney = (args.where.moneyBalance as { gte?: bigint } | undefined)?.gte;
        if (minMoney !== undefined && target.moneyBalance < minMoney) return { count: 0 };
        const minBank = (args.where.bankBalance as { gte?: bigint } | undefined)?.gte;
        if (minBank !== undefined && target.bankBalance < minBank) return { count: 0 };
        const minPts = (args.where.pointsBalance as { gte?: number } | undefined)?.gte;
        if (minPts !== undefined && target.pointsBalance < minPts) return { count: 0 };
        await updateProfile({ where: { id: target.id }, data: args.data });
        return { count: 1 };
      },
      findUniqueOrThrow: (args: { where: { id: string } }) => {
        const found = [...profiles.values()].find((p) => p.id === args.where.id);
        if (!found) throw new Error("Missing profile");
        return Promise.resolve({ ...found });
      },
      findMany: (args: { where: { groupJid?: string } }) =>
        Promise.resolve(
          [...profiles.values()]
            .filter((p) => !args.where.groupJid || p.groupJid === args.where.groupJid)
            .map((p) => ({ ...p })),
        ),
    },
    groupMemberTransaction: {
      createMany: (args: {
        data: {
          userJid: string;
          type: string;
          amount: bigint | number;
          note?: string;
        }[];
      }) => {
        for (const row of args.data) {
          txLogs.push({
            userJid: row.userJid,
            type: row.type,
            amount: row.amount,
            note: row.note,
          });
        }
        return Promise.resolve({ count: args.data.length });
      },
    },
    tenantGroup: {
      findUnique: () => Promise.resolve({ ...tenant }),
      update: (args: { data: Record<string, unknown> }) => {
        if ("treasuryBalance" in args.data) {
          tenant = {
            ...tenant,
            treasuryBalance: applyNumericOp(tenant.treasuryBalance, args.data.treasuryBalance) as bigint,
          };
        }
        if ("worldBossState" in args.data) {
          tenant = {
            ...tenant,
            worldBossState: args.data.worldBossState as TenantGroup["worldBossState"],
          };
        }
        if ("groupEventState" in args.data) {
          tenant = {
            ...tenant,
            groupEventState: args.data.groupEventState as TenantGroup["groupEventState"],
          };
        }
        return Promise.resolve({ ...tenant });
      },
    },
  };

  const profileRepo = {
    findOrCreate: (groupJid: string, userJid: string) => {
      const existing = profiles.get(userJid);
      if (existing) return Promise.resolve({ ...existing });
      const created = buildMemberProfile({
        id: `pb_${String(seq++)}`,
        groupJid,
        userJid,
      });
      profiles.set(userJid, created);
      return Promise.resolve({ ...created });
    },
    findByGroupAndUser: (_groupJid: string, userJid: string) => {
      const existing = profiles.get(userJid);
      return Promise.resolve(existing ? { ...existing } : null);
    },
    listRecentActiveProfiles: (_groupJid: string, excludeJid: string) =>
      Promise.resolve([...profiles.values()].filter((p) => p.userJid !== excludeJid)),
  };

  const txRepo = {
    create: (data: {
      userJid: string;
      type: string;
      amount: bigint | number;
      note?: string;
    }) => {
      txLogs.push({
        userJid: data.userJid,
        type: data.type,
        amount: data.amount,
        note: data.note,
      });
      return Promise.resolve({});
    },
  };

  const redeemRepo = {
    findByGroupAndCode: () => Promise.resolve(null as GroupRedeemCode | null),
    tryMarkRedeemed: () => Promise.resolve(false),
    listActiveByGroup: () => Promise.resolve([] as GroupRedeemCode[]),
  };

  const random = {
    intBetween: (min: number, max: number) => (opts.fixedInt ? opts.fixedInt(min, max) : min),
    chance: () => opts.fixedChance ?? false,
  };

  const db = {
    $transaction: <T>(fn: (argTx: typeof tx) => Promise<T>): Promise<T> => fn(tx),
    tenantGroup: tx.tenantGroup,
    groupMemberProfile: tx.groupMemberProfile,
  };

  return {
    profiles,
    txLogs,
    getTenant: () => tenant,
    profileRepo,
    txRepo,
    redeemRepo,
    random,
    db,
  };
}

void test("Phase B1: property auto-harvest during .beliproperti/.jualproperti is taxed 10% and triggers daily wealth tax", async () => {
  const t0 = new Date("2026-11-29T12:00:00+07:00");
  const t0Ms = t0.getTime();
  let state = createDefaultRpgState();
  state = withPropertyDelta(state, "warung", 1); // 45_000n/hour
  state = withPropertyHarvestAt(state, t0Ms - 10 * 3_600_000); // 10 hours -> 450_000n gross

  const h = createPhaseBHarness([
    {
      userJid: U1,
      moneyBalance: 2_000_000_000n,
      bankBalance: 5_000_000_000n, // Net worth >= 7B (> 2B threshold)
      rpgState: serializeRpgState(state) as never,
    },
  ]);

  const service = new RpgExpansionService(
    h.profileRepo,
    h.txRepo,
    h.redeemRepo,
    undefined,
    h.db as never,
  );

  const buyRes = await service.buyProperty(GID, U1, "warung", 1, t0);
  // Gross harvest = 450_000n, 10% tax = 45_000n -> net autoHarvested = 405_000n
  assert.equal(buyRes.autoHarvested, 405_000n);
  // Daily wealth tax must also trigger and mark autoWealthTaxDay = today WIB
  const afterBuyState = parseRpgState(h.profiles.get(U1)?.rpgState);
  assert.equal(afterBuyState.autoWealthTaxDay, toWibDateKey(t0));
  assert.ok(h.txLogs.some((l) => l.note?.startsWith("auto_wealth_tax")));
  assert.ok(h.getTenant().treasuryBalance > 100_000_000n + 45_000n);

  // Move forward 5 hours then sell 1 warung: auto-harvest inside sellProperty also applies 10% property tax
  const tSell = new Date(t0Ms + 5 * 3_600_000);
  const treasuryBeforeSell = h.getTenant().treasuryBalance;
  const sellRes = await service.sellProperty(GID, U1, "warung", 1, tSell);
  assert.equal(sellRes.autoHarvested, 405_000n); // 2 units * 45_000n * 5h = 450_000n gross -> 405_000n net
  assert.equal(h.getTenant().treasuryBalance, treasuryBeforeSell + 45_000n);
});

void test("Phase B1: .cairdeposito and .jualsaham and .dividen apply daily auto wealth tax for Top 10 net worth", async () => {
  const t0 = new Date("2026-11-29T13:00:00+07:00");
  const t0Ms = t0.getTime();
  let depState = createDefaultRpgState();
  depState = withDeposito(depState, {
    principal: "100000000",
    depositedAt: t0Ms - 10 * 3_600_000,
    ratePercent: 4,
  });

  let stockState = createDefaultRpgState();
  stockState = withStockHolding(stockState, "BBCA", { lots: 2, avgPrice: "1000000" });

  let divState = createDefaultRpgState();
  divState = withStartup(divState, {
    level: 2,
    employees: 2,
    name: "PT Uji",
    lastDividendAt: t0Ms - 20 * 3_600_000,
  });

  const h = createPhaseBHarness([
    {
      userJid: U1,
      moneyBalance: 100_000_000n,
      bankBalance: 6_000_000_000n,
      rpgState: serializeRpgState(depState) as never,
    },
    {
      userJid: U2,
      moneyBalance: 100_000_000n,
      bankBalance: 6_000_000_000n,
      rpgState: serializeRpgState(stockState) as never,
    },
    {
      id: "pb_3",
      userJid: "6282220003@s.whatsapp.net",
      level: 50,
      moneyBalance: 100_000_000n,
      bankBalance: 6_000_000_000n,
      rpgState: serializeRpgState(divState) as never,
    },
  ]);

  const expansion = new RpgExpansionService(
    h.profileRepo,
    h.txRepo,
    h.redeemRepo,
    undefined,
    h.db as never,
  );
  const career = new CareerPrestigeService(
    h.profileRepo,
    h.txRepo,
    expansion,
    h.db as never,
  );

  await expansion.withdrawDeposito(GID, U1, t0);
  assert.equal(parseRpgState(h.profiles.get(U1)?.rpgState).autoWealthTaxDay, toWibDateKey(t0));

  await expansion.sellStock(GID, U2, "BBCA", 1, t0);
  assert.equal(parseRpgState(h.profiles.get(U2)?.rpgState).autoWealthTaxDay, toWibDateKey(t0));

  await career.claimDividend(GID, "6282220003@s.whatsapp.net", t0);
  assert.equal(
    parseRpgState(h.profiles.get("6282220003@s.whatsapp.net")?.rpgState).autoWealthTaxDay,
    toWibDateKey(t0),
  );
});

void test("Phase B2: Startup ROI & valuation curve and Global Prestige +8%/star boost across RPG & Career", async () => {
  // 1. Verify Startup cost & valuation & max dividend
  assert.equal(getStartupUpgradeCost(0), STARTUP_CREATE_COST);
  assert.equal(getStartupUpgradeCost(9), STARTUP_CREATE_COST * 10n);
  const expectedVal = (STARTUP_CREATE_COST * BigInt(STARTUP_MAX_LEVEL) * BigInt(STARTUP_MAX_LEVEL + 1)) / 2n + 20_000_000n * 50n;
  assert.equal(getStartupValuation(STARTUP_MAX_LEVEL, 50), expectedVal);
  assert.equal(getStartupDividendPayout(STARTUP_MAX_LEVEL, 50), 255_000_000n);

  // 2. Compare Prestige 0 vs Prestige 5 (+40%) on runJob("ojol") & Boss hit
  let st0 = createDefaultRpgState();
  st0 = withPrestige(st0, 0);
  let st5 = createDefaultRpgState();
  st5 = withPrestige(st5, 5);

  const h = createPhaseBHarness(
    [
      { userJid: U1, moneyBalance: 10_000_000n, rpgState: serializeRpgState(st0) as never },
      { userJid: U2, moneyBalance: 10_000_000n, rpgState: serializeRpgState(st5) as never },
    ],
    { fixedInt: (min) => min, fixedChance: false },
  );

  const rpgEco = new RpgEconomyService(h.profileRepo, h.txRepo, h.random, h.db as never);
  const job0 = await rpgEco.runJob(GID, U1, "mulung", new Date("2026-11-29T10:00:00+07:00"));
  const job5 = await rpgEco.runJob(GID, U2, "mulung", new Date("2026-11-29T10:00:00+07:00"));

  assert.equal((job0.moneyGained * 140n) / 100n, job5.moneyGained);
  assert.equal(Math.round(job0.xpGained * 1.4), job5.xpGained);
});

void test("Phase B2: Rank-scaled .weekly and .monthly reward multipliers benefit Endgame ranks", async () => {
  const h = createPhaseBHarness(
    [
      { userJid: U1, experience: 0, limitBalance: 0, moneyBalance: 0n }, // Warrior (1x)
      { userJid: U2, experience: 26_000_000, limitBalance: 0, moneyBalance: 0n }, // Immortal [MAX] (30x)
    ],
    { fixedInt: (min) => min },
  );

  const periodic = new PeriodicRewardService(h.profileRepo, h.random, h.db as never);
  const tNow = new Date("2026-11-29T10:00:00+07:00");

  const wkWarrior = await periodic.claimWeekly(GID, U1, tNow);
  const wkImmortal = await periodic.claimWeekly(GID, U2, tNow);

  assert.equal(wkWarrior.rank, "Warrior");
  assert.equal(wkImmortal.rank, "Immortal [MAX]");
  assert.equal(
    wkImmortal.moneyGained,
    (wkWarrior.moneyGained * BigInt(PERIODIC_RANK_MULTIPLIERS["Immortal [MAX]"].moneyMultPct)) /
      100n,
  );
  assert.equal(
    wkImmortal.xpGained,
    Math.round((wkWarrior.xpGained * PERIODIC_RANK_MULTIPLIERS["Immortal [MAX]"].xpMultPct) / 100),
  );
  assert.equal(
    wkImmortal.limitGained - wkWarrior.limitGained,
    PERIODIC_RANK_MULTIPLIERS["Immortal [MAX]"].extraLimit,
  );

  // Keep U1 at 0 XP so monthly compares pure Warrior (1x) vs Immortal [MAX] (30x)
  const u1Prof = h.profiles.get(U1);
  if (u1Prof) u1Prof.experience = 0;

  const moWarrior = await periodic.claimMonthly(GID, U1, tNow);
  const moImmortal = await periodic.claimMonthly(GID, U2, tNow);
  assert.equal(
    moImmortal.moneyGained,
    (moWarrior.moneyGained * BigInt(PERIODIC_RANK_MULTIPLIERS["Immortal [MAX]"].moneyMultPct)) /
      100n,
  );
});

void test("Phase B3: overdue .pinjol blocks .transfer and seizes 50% of .panenproperti income", async () => {
  const t0 = new Date("2026-11-29T14:00:00+07:00");
  const t0Ms = t0.getTime();
  let state = createDefaultRpgState();
  state = withLoan(state, {
    principal: "10000000",
    interest: "2000000",
    borrowedAt: t0Ms - 5 * 24 * 3_600_000,
    dueAt: t0Ms - 3_600_000, // overdue 1h! (total due = 12M)
  });
  state = withPropertyDelta(state, "warung", 10); // 450_000n/h
  state = withPropertyHarvestAt(state, t0Ms - 10 * 3_600_000); // 4_500_000n gross

  const h = createPhaseBHarness([
    { userJid: U1, moneyBalance: 50_000_000n, rpgState: serializeRpgState(state) as never },
    { userJid: U2, moneyBalance: 5_000_000n },
  ]);

  const walletBank = new WalletBankService(h.profileRepo, h.txRepo, h.db as never);
  await assert.rejects(
    () => walletBank.transferMoney(GID, U1, U2, 1_000_000n, t0),
    /tunggakan pinjol jatuh tempo/,
  );

  const expansion = new RpgExpansionService(
    h.profileRepo,
    h.txRepo,
    h.redeemRepo,
    undefined,
    h.db as never,
  );
  const harvest = await expansion.harvestProperties(GID, U1, t0);
  // Gross 4.5M -> 10% tax = 450k -> net before seizure = 4_050_000n -> 50% seized = 2_025_000n -> harvestedMoney = 2_025_000n
  assert.equal(harvest.operationalTax, 450_000n);
  assert.equal(harvest.harvestedMoney, 2_025_000n);
  assert.equal(BigInt(parseRpgState(h.profiles.get(U1)?.rpgState).loan?.principal ?? "0") < 10_000_000n, true);
});

void test("Phase B4: World Boss anti-leech denies free crate & scales XP when damage share < 3%, Solo Boss XP buffed, Brankas blocks .serang", async () => {
  // 1. Check Solo Endgame Boss XP specs
  assert.equal(SOLO_ENDGAME_BOSS_SPECS.titan.xp, 2_600);
  assert.equal(SOLO_ENDGAME_BOSS_SPECS.monarch.xp, 4_500);
  assert.equal(SOLO_ENDGAME_BOSS_SPECS.overlord.xp, 7_200);

  // 2. World Boss anti-leech (< 3% damage in multi-attacker kill)
  const weakState = createDefaultRpgState(); // Lv 1 no gear -> min 250 dmg
  const carryState = withPropertyDelta(createDefaultRpgState(), "warung", 0);
  const h = createPhaseBHarness(
    [
      {
        userJid: U1, // Finisher carry (high level / pre-seeded damage)
        level: 40,
        rpgState: serializeRpgState(carryState) as never,
      },
      {
        userJid: U2, // Leecher (deals 1 minimal hit < 3% total)
        level: 1,
        rpgState: serializeRpgState(weakState) as never,
      },
    ],
    { fixedInt: (min) => min, fixedChance: false },
  );

  const raidService = new RaidFarmBuffBountyService(
    h.profileRepo,
    h.txRepo,
    h.random,
    h.db as never,
  );

  const t0 = 1_760_000_000_000;
  const spawned = await raidService.inspectOrSpawnWorldBoss(GID, t0);
  // Preload U1 having dealt almost all HP except remaining 300 HP
  const firstBoss = WORLD_BOSS_CATALOG[0];
  assert.ok(firstBoss);
  spawned.boss.damageByUser.set(U1, firstBoss.maxHp - 500);
  spawned.boss.currentHp = 500;

  // U2 hits once for 250 dmg (~0.25% of total damage!)
  await raidService.attackWorldBoss(GID, U2, t0 + 1_000);
  // U1 lands killing blow
  const finish = await raidService.attackWorldBoss(GID, U1, t0 + 2_000);
  assert.equal(finish.defeated, true);

  const u1Dist = finish.distributions.find((d) => d.userJid === U1);
  const u2Dist = finish.distributions.find((d) => d.userJid === U2);
  assert.ok(u1Dist && u2Dist);
  assert.ok(u1Dist.crateGained !== null, "Carry finisher must receive crate");
  assert.equal(u2Dist.crateGained, null, "1-hit leecher < 3% damage must NOT get crate");
  assert.ok(u2Dist.xpGained < u1Dist.xpGained / 3, "Leecher XP must be scaled down significantly");

  // 3. Brankas shield blocks .serang
  const defenderState = withInsuranceUntil(createDefaultRpgState(), "brankas", t0 + 3_600_000);
  const attackerState = createDefaultRpgState();
  const hPvp = createPhaseBHarness([
    { userJid: U1, moneyBalance: 50_000_000n, rpgState: serializeRpgState(attackerState) as never },
    { userJid: U2, moneyBalance: 50_000_000n, rpgState: serializeRpgState(defenderState) as never },
  ]);
  const grpService = new RpgGroupInteractionService(
    hPvp.profileRepo,
    hPvp.txRepo,
    hPvp.random,
    hPvp.db as never,
  );
  await assert.rejects(
    () => grpService.attackPlayer(GID, U1, U2, new Date(t0)),
    /Asuransi Brankas/,
  );
});

void test("Phase B4 Bugfix: .sabungpet Lv.25 always beats Lv.21 of same tier/stage, prints breakdown, and enforces 2-way confirmation", async () => {
  assert.equal(commandRouter.has("sabungpet"), true);

  let stateA = createDefaultRpgState();
  // Pet A: Naga Lv.25 newly leveled up (exp = 0), Stage 0
  stateA = withPetState(stateA, "naga", { level: 25, exp: 0, hunger: 100, stage: 0 });
  let stateB = createDefaultRpgState();
  // Pet B: Naga Lv.21 almost leveling up (exp = 9_999!), Stage 0 -> previously +499 hidden EXP power beat Lv.25!
  stateB = withPetState(stateB, "naga", { level: 21, exp: 9_999, hunger: 100, stage: 0 });

  const h = createPhaseBHarness(
    [
      { userJid: U1, moneyBalance: 20_000_000n, rpgState: serializeRpgState(stateA) as never },
      { userJid: U2, moneyBalance: 20_000_000n, rpgState: serializeRpgState(stateB) as never },
    ],
    {
      // Give opponent MAX roll (45) and challenger MIN roll (10) -> Lv.25 still wins (+60 base diff > 35 roll gap)!
      fixedInt: (min, max) => (min === 10 && max === 45 ? min : max),
    },
  );

  // Override roll so U1 gets 10 and U2 gets 45 (worst-case roll for Lv.25)
  let rollCall = 0;
  const arena = new ArenaGiveawayShopService(
    h.profileRepo,
    h.txRepo,
    {
      intBetween: () => {
        rollCall += 1;
        return rollCall === 1 ? 10 : 45;
      },
      chance: () => false,
    },
    h.db as never,
  );

  const t0 = 1_760_000_000_000;
  // Create 2-way challenge -> balances untouched until accepted
  const challenge = await arena.createPetArenaChallenge(GID, U1, U2, 2_000_000n, t0);
  assert.equal(challenge.challengerPet.basePower, 575);
  assert.equal(challenge.opponentPet.basePower, 515);
  assert.equal(h.profiles.get(U1)?.moneyBalance, 20_000_000n);
  assert.equal(h.profiles.get(U2)?.moneyBalance, 20_000_000n);

  // Wrong user cannot accept
  await assert.rejects(
    () => arena.acceptPetArenaChallenge(GID, U1, t0 + 1_000),
    /member yang ditantang/,
  );

  // Opponent accepts -> Lv.25 beats Lv.21 despite roll disadvantage and gives transparent power components!
  const res = await arena.acceptPetArenaChallenge(GID, U2, t0 + 2_000);
  assert.equal(res.winnerJid, U1);
  assert.equal(res.challengerPet.basePower, 575);
  assert.equal(res.challengerPet.tierBonus, 125);
  assert.equal(res.challengerPet.roll, 10);
  assert.equal(res.challengerPet.power, 710);
  assert.equal(res.opponentPet.basePower, 515);
  assert.equal(res.opponentPet.tierBonus, 125);
  assert.equal(res.opponentPet.roll, 45);
  assert.equal(res.opponentPet.power, 685);

  // Reject path cancels cleanly
  const challenge2 = await arena.createPetArenaChallenge(GID, U1, U2, 1_000_000n, t0 + 40 * 60 * 1000);
  const cancelled = arena.rejectPetArenaChallenge(GID, challenge2.opponentJid, t0 + 40 * 60 * 1000 + 100);
  assert.equal(cancelled.challengerJid, U1);
});

void test("Phase B4: expired .bounty refunds 85% and failed .burubounty charges proportional 8% penalty with ATM fallback", async () => {
  const h = createPhaseBHarness(
    [
      { userJid: U1, moneyBalance: 60_000_000n, bankBalance: 0n, level: 5 },
      { userJid: U2, moneyBalance: 100_000n, bankBalance: 10_000_000n, level: 1 }, // low wallet, rich bank
      {
        id: "pb_target",
        userJid: "6282220003@s.whatsapp.net",
        level: 80, // Strong target so hunter U2 loses
      },
    ],
    { fixedInt: (min) => min },
  );

  const raidService = new RaidFarmBuffBountyService(
    h.profileRepo,
    h.txRepo,
    h.random,
    h.db as never,
  );

  const t0 = 1_760_000_000_000;
  await raidService.postBounty(GID, U1, "6282220003@s.whatsapp.net", 50_000_000n, t0);
  assert.equal(h.profiles.get(U1)?.moneyBalance, 10_000_000n);

  // Failed hunt on 50M bounty -> 8% penalty = 4_000_000n -> takes 100k wallet + 3.9M bank!
  const failHunt = await raidService.huntBounty(GID, U2, "6282220003@s.whatsapp.net", t0 + 1_000);
  assert.equal(failHunt.won, false);
  assert.equal(failHunt.failPenaltyPaid, 4_000_000n);
  assert.equal(h.profiles.get(U2)?.moneyBalance, 0n);
  assert.equal(h.profiles.get(U2)?.bankBalance, 6_100_000n);

  // Fast-forward past 24h TTL -> loadBounties sweeps & refunds 85% of 50M = 42.5M back to U1
  const afterExpiry = await raidService.loadBounties(GID, t0 + 25 * 3_600_000);
  assert.equal(afterExpiry.length, 0);
  const expectedRefund = (50_000_000n * BigInt(BOUNTY_EXPIRE_REFUND_PERCENT)) / 100n;
  assert.equal(h.profiles.get(U1)?.moneyBalance, 10_000_000n + expectedRefund);
});
