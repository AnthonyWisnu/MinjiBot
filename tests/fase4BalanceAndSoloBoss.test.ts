import assert from "node:assert/strict";
import test from "node:test";
import type { GroupMemberProfile, TenantGroup } from "@prisma/client";

import { commandRouter } from "../src/commands";
import { menuService } from "../src/services/menu/menu.service";
import { DailyClaimService } from "../src/services/member/dailyClaim.service";
import {
  AUTO_WEALTH_TAX_DAILY_CAP,
  AUTO_WEALTH_TAX_THRESHOLD,
  computeAutoWealthTax,
  resolveAutoWealthTaxBps,
} from "../src/services/rpg/autoWealthTax";
import {
  getCryptoMarketOverviewAt,
  CryptoMarketService,
} from "../src/services/rpg/cryptoMarket.service";
import { resetDynamicMarketsForTests } from "../src/services/rpg/dynamicMarket.engine";
import { INFINITE_RPG_COOLDOWNS_MS } from "../src/services/rpg/cooldownCatalog";
import {
  getCommodityMarketQuotesAt,
  RaidFarmBuffBountyService,
  WORLD_BOSS_CATALOG,
  WORLD_BOSS_MAX_DAMAGE_PER_HIT,
} from "../src/services/rpg/raidFarmBuffBounty.service";
import {
  BOSS_FIGHT_SPECS,
  computeDungeonPowerBonusPct,
  getNextPetEvolutionSpec,
  getPetExpToNextLevel,
  getRamuanExpPerBottle,
  getToolUpgradeRequirements,
  KAPSUL_PET_EXP,
  resolveCorruptionPetSynergy,
  resolveDungeonPetSynergy,
  SHOP_ITEM_MAP,
  SOLO_ENDGAME_BOSS_SPECS,
  TOOL_ENCHANT_MATERIALS,
  TOOL_ENCHANT_MONEY_COST,
} from "../src/services/rpg/rpgCatalog";
import {
  getStockMarketOverviewAt,
  resolveStockMarketSession,
} from "../src/services/rpg/rpgExpansionCatalog";
import { RpgExpansionService } from "../src/services/rpg/rpgExpansion.service";
import { RpgEconomyService } from "../src/services/rpg/rpgEconomy.service";
import { RpgGroupInteractionService } from "../src/services/rpg/rpgGroupInteraction.service";
import {
  calculatePlayerCombatPower,
  calculateToolRepairQuote,
  RpgInfiniteService,
  rpgInfiniteService,
} from "../src/services/rpg/rpgInfinite.service";
import {
  createDefaultRpgState,
  MAX_PET_LEVEL,
  MAX_TOOL_LEVEL,
  parseRpgState,
  PET_TYPES,
  resolveSetResonance,
  serializeRpgState,
  withItemsDelta,
  withPetExpedition,
  withPetState,
  withToolsDurabilityDelta,
  withToolState,
  withUpdatedCooldown,
} from "../src/services/rpg/rpgState";
import { buildCommandContext, buildMemberProfile, buildTenantGroup } from "./helpers/factories";

const GROUP_JID = "120363999000444444@g.us";
const USER_A = "628111000555@s.whatsapp.net";
const USER_B = "628111000666@s.whatsapp.net";

function applyNumericField(current: bigint | number, op: unknown): bigint | number {
  if (typeof op === "bigint" || typeof op === "number") return op;
  if (op && typeof op === "object") {
    const rec = op as Record<string, unknown>;
    if (
      "increment" in rec &&
      (typeof rec.increment === "bigint" || typeof rec.increment === "number")
    ) {
      return typeof current === "bigint"
        ? current + BigInt(rec.increment)
        : current + Number(rec.increment);
    }
    if (
      "decrement" in rec &&
      (typeof rec.decrement === "bigint" || typeof rec.decrement === "number")
    ) {
      return typeof current === "bigint"
        ? current - BigInt(rec.decrement)
        : current - Number(rec.decrement);
    }
  }
  return current;
}

function createFase4Harness(
  seeds: Partial<GroupMemberProfile>[],
  opts: {
    treasury?: bigint;
    intValue?: (min: number, max: number) => number;
    chanceValue?: boolean;
  } = {},
) {
  const profiles = new Map<string, GroupMemberProfile>();
  let tenant: TenantGroup = buildTenantGroup({
    groupJid: GROUP_JID,
    treasuryBalance: opts.treasury ?? 20_000_000_000_000n,
    groupEventState: null,
  });
  let seq = 1;

  for (const seed of seeds) {
    const built = buildMemberProfile({
      id: seed.id ?? `p4_${String(seq++)}`,
      groupJid: seed.groupJid ?? GROUP_JID,
      userJid: seed.userJid ?? USER_A,
      level: seed.level ?? 45,
      experience: seed.experience ?? 50_000,
      moneyBalance: seed.moneyBalance ?? 5_000_000_000n,
      totalMoneyEarned: seed.totalMoneyEarned ?? 5_000_000_000n,
      ...seed,
    });
    profiles.set(built.userJid, built);
  }

  const findOrCreate = (groupJid: string, userJid: string): Promise<GroupMemberProfile> => {
    const existing = profiles.get(userJid);
    if (existing) return Promise.resolve(existing);
    const created = buildMemberProfile({
      id: `p4_${String(seq++)}`,
      groupJid,
      userJid,
      moneyBalance: 100_000_000n,
      totalMoneyEarned: 100_000_000n,
    });
    profiles.set(userJid, created);
    return Promise.resolve(created);
  };

  const updateProfile = (args: {
    where: Record<string, unknown>;
    data: Record<string, unknown>;
  }) => {
    const byId =
      typeof args.where.id === "string"
        ? Array.from(profiles.values()).find((p) => p.id === args.where.id)
        : undefined;
    const byPair = args.where.groupJid_userJid as { userJid?: string } | undefined;
    const target = byId ?? (byPair?.userJid ? profiles.get(byPair.userJid) : undefined);
    if (!target) {
      throw new Error("Profile not found in test harness");
    }
    const next: GroupMemberProfile = { ...target };
    if ("moneyBalance" in args.data) {
      next.moneyBalance = applyNumericField(
        target.moneyBalance,
        args.data.moneyBalance,
      ) as bigint;
    }
    if ("bankBalance" in args.data) {
      next.bankBalance = applyNumericField(target.bankBalance, args.data.bankBalance) as bigint;
    }
    if ("totalMoneyEarned" in args.data) {
      next.totalMoneyEarned = applyNumericField(
        target.totalMoneyEarned,
        args.data.totalMoneyEarned,
      ) as bigint;
    }
    if ("experience" in args.data) {
      next.experience = applyNumericField(target.experience, args.data.experience) as number;
    }
    if ("level" in args.data && typeof args.data.level === "number") {
      next.level = args.data.level;
    }
    if ("rpgState" in args.data) {
      next.rpgState = args.data.rpgState as GroupMemberProfile["rpgState"];
    }
    if ("lastDailyAt" in args.data) {
      next.lastDailyAt = args.data.lastDailyAt as Date | null;
    }
    if ("dailyStreak" in args.data && typeof args.data.dailyStreak === "number") {
      next.dailyStreak = args.data.dailyStreak;
    }
    if ("limitBalance" in args.data) {
      next.limitBalance = applyNumericField(target.limitBalance, args.data.limitBalance) as number;
    }
    if ("pointsBalance" in args.data) {
      next.pointsBalance = applyNumericField(
        target.pointsBalance,
        args.data.pointsBalance,
      ) as number;
    }
    profiles.set(next.userJid, next);
    return Promise.resolve(next);
  };

  const tx = {
    groupMemberProfile: {
      findMany: () => Promise.resolve(Array.from(profiles.values())),
      update: updateProfile,
      updateMany: async (args: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => {
        const target = Array.from(profiles.values()).find((p) => p.id === args.where.id);
        if (!target) return { count: 0 };
        const minMoney = (args.where.moneyBalance as { gte?: bigint } | undefined)?.gte;
        if (minMoney !== undefined && target.moneyBalance < minMoney) return { count: 0 };
        await updateProfile({ where: { id: target.id }, data: args.data });
        return { count: 1 };
      },
      findUniqueOrThrow: (args: { where: Record<string, unknown> }) => {
        const found = Array.from(profiles.values()).find((p) => p.id === args.where.id);
        if (!found) throw new Error("Missing profile");
        return Promise.resolve(found);
      },
    },
    tenantGroup: {
      findUnique: () => Promise.resolve(tenant),
      findUniqueOrThrow: () => Promise.resolve(tenant),
      update: (args: { data: Record<string, unknown> }) => {
        const nextTreasury =
          "treasuryBalance" in args.data
            ? (applyNumericField(tenant.treasuryBalance, args.data.treasuryBalance) as bigint)
            : tenant.treasuryBalance;
        const nextGroupEventState =
          args.data.groupEventState !== undefined
            ? (args.data.groupEventState as TenantGroup["groupEventState"])
            : tenant.groupEventState;
        tenant = {
          ...tenant,
          treasuryBalance: nextTreasury,
          groupEventState: nextGroupEventState,
        };
        return Promise.resolve(tenant);
      },
    },
  };

  const db = {
    $transaction: async <T>(fn: (trx: typeof tx) => Promise<T>): Promise<T> => fn(tx),
    groupMemberProfile: tx.groupMemberProfile,
    tenantGroup: tx.tenantGroup,
  };

  const random = {
    intBetween: (min: number, max: number) =>
      opts.intValue ? opts.intValue(min, max) : Math.floor((min + max) / 2),
    chance: () => opts.chanceValue ?? false,
  };

  return {
    profiles,
    getTenant: () => tenant,
    profileRepo: {
      findOrCreate,
      findByGroupAndUser: (_g: string, u: string) => Promise.resolve(profiles.get(u) ?? null),
      findAllByGroup: () => Promise.resolve(Array.from(profiles.values())),
    },
    txRepo: { create: () => Promise.resolve({}) },
    db,
    random,
  };
}

void test("Fase 4 Part J: Auto-Wealth Tax Opsi 1 (0,15%-0,25% + cap Rp 1M/hari) & UI labels", async () => {
  assert.equal(AUTO_WEALTH_TAX_DAILY_CAP, 1_000_000_000n);
  assert.equal(resolveAutoWealthTaxBps(AUTO_WEALTH_TAX_THRESHOLD), 0n);
  assert.equal(resolveAutoWealthTaxBps(5_000_000_000n), 15n);
  assert.equal(resolveAutoWealthTaxBps(25_000_000_000n), 20n);
  assert.equal(resolveAutoWealthTaxBps(250_000_000_000n), 25n);

  // Rp 200 Miliar -> excess 198 M * 0,25% = 495 Jt (< cap Rp 1M); Rp 500M -> capped di Rp 1M!
  assert.equal(computeAutoWealthTax(200_000_000_000n), 495_000_000n);
  assert.equal(computeAutoWealthTax(500_000_000_000n), 1_000_000_000n);

  const whaleState = createDefaultRpgState();
  const h = createFase4Harness([
    {
      userJid: USER_A,
      level: 80,
      moneyBalance: 1_000_000_000n,
      bankBalance: 500_000_000_000n,
      rpgState: serializeRpgState(whaleState),
    },
  ]);

  const dailySvc = new DailyClaimService(
    undefined,
    h.profileRepo,
    h.random,
    h.db,
  );
  const res = await dailySvc.claimDaily(GROUP_JID, USER_A, new Date("2026-11-29T03:00:00.000Z"));
  assert.equal(res.autoWealthTaxPaid, 1_000_000_000n);
});

void test("Fase 4 Part K: Biaya Gear Lv.1-30, Enchant Rp 50Jt, Ramuan 320 botol & Kapsul 3.000 EXP", () => {
  let swordTotalMoney = 0n;
  let swordBerlian = 0;
  let swordEmas = 0;
  for (let lv = 2; lv <= MAX_TOOL_LEVEL; lv += 1) {
    const req = getToolUpgradeRequirements("sword", lv);
    swordTotalMoney += req.moneyCost;
    swordBerlian += req.materials.berlian ?? 0;
    swordEmas += req.materials.emas ?? 0;
  }
  assert.equal(swordTotalMoney, 3_273_375_000n);
  assert.equal(swordBerlian, 47);
  assert.equal(swordEmas, 401);

  assert.equal(TOOL_ENCHANT_MONEY_COST, 50_000_000n);
  assert.deepEqual(TOOL_ENCHANT_MATERIALS, { emas: 6, berlian: 2 });
  assert.equal(SHOP_ITEM_MAP.get("ramuanpet")?.buyPrice, 3_500_000n);
  assert.equal(KAPSUL_PET_EXP, 3_000);

  let bottles = 9;
  for (let lv = 10; lv < MAX_PET_LEVEL; lv += 1) {
    const perBottle = getRamuanExpPerBottle(lv) ?? 1;
    bottles += Math.ceil(getPetExpToNextLevel(lv) / perBottle);
  }
  assert.equal(bottles, 320);

  // Evo Stage 1-5: 4 / 10 / 25 / 55 / 110 Jt * tier -> Kucing 204 Jt, Phonix 1.224 M
  let phonixCost = 0n;
  let kucingCost = 0n;
  for (let stage = 0; stage < 5; stage += 1) {
    const np = getNextPetEvolutionSpec("phonix", stage);
    const nk = getNextPetEvolutionSpec("kucing", stage);
    if (np) phonixCost += np.costMoney;
    if (nk) kucingCost += nk.costMoney;
  }
  assert.equal(kucingCost, 204_000_000n);
  assert.equal(phonixCost, 1_224_000_000n);
});

void test("Fase 4 Part L: Set Resonance, Team Pet Synergy, Durability Mastery, Expedition Lv.50 & Gather/Job scaling", async () => {
  // 1. Set Resonance & Team Pet Synergy power & repair discount
  let base = createDefaultRpgState();
  base = withToolState(base, "sword", {
    level: 30,
    durability: 60,
    enchant: { id: "sturdy", tier: "mythic" },
  });
  base = withToolState(base, "armor", {
    level: 30,
    durability: 60,
    enchant: { id: "sturdy", tier: "mythic" },
  });
  const resonance = resolveSetResonance(base);
  assert.equal(resonance.tier, "mythic");
  assert.equal(resonance.powerBonusPct, 25);
  assert.equal(resonance.repairDiscountPct, 35);

  const plainPower = calculatePlayerCombatPower(45, base, undefined, 1_786_000_000_000);
  const withSixStage5Pets = withPetState(
    withPetState(
      withPetState(
        withPetState(
          withPetState(
            withPetState(base, "kucing", { level: 50, exp: 0, hunger: 100, stage: 5 }),
            "kyubi",
            { level: 50, exp: 0, hunger: 100, stage: 5 },
          ),
          "centaur",
          { level: 50, exp: 0, hunger: 100, stage: 5 },
        ),
        "griffin",
        { level: 50, exp: 0, hunger: 100, stage: 5 },
      ),
      "naga",
      { level: 50, exp: 0, hunger: 100, stage: 5 },
    ),
    "phonix",
    { level: 50, exp: 0, hunger: 100, stage: 5 },
  );
  const synergyPower = calculatePlayerCombatPower(
    45,
    withSixStage5Pets,
    undefined,
    1_786_000_000_000,
  );
  assert.ok(synergyPower > plainPower);

  // Repair quote with state receives Mythic Set (-35%) + Team Pet Synergy (-12%) + Sturdy (-25%) = -72% discount!
  const unDiscountedQuote = calculateToolRepairQuote("armor", 30, 60);
  const discountedQuote = calculateToolRepairQuote("armor", 30, 60, withSixStage5Pets);
  assert.ok(discountedQuote.moneyCost < unDiscountedQuote.moneyCost / 2n);

  // Durability Mastery + Sturdy 65% discount
  const afterWear = withToolsDurabilityDelta(base, { armor: -10 });
  assert.equal(afterWear.tools.armor.durability, 56);

  // 2. Expedition Lv.50 + Stage 5 Alchemy Drops & Pickaxe Lv.30 in .nambang / .nebang
  const nowMs = 1_786_100_000_000;
  let expState = withSixStage5Pets;
  expState = withPetState(expState, "kyubi", { level: 50, exp: 0, hunger: 100, stage: 5 });
  expState = withPetExpedition(expState, {
    pet: "kyubi",
    zoneId: "gunung_naga",
    startedAt: nowMs - 6_000_000,
    endsAt: nowMs - 1_000,
  });
  expState = withToolState(expState, "pickaxe", {
    level: 30,
    durability: 100,
    enchant: { id: "vein_seeker", tier: "mythic" },
  });
  expState = withToolState(expState, "fishingrod", {
    level: 30,
    durability: 100,
    enchant: { id: "abundant_harvest", tier: "mythic" },
  });
  expState = withItemsDelta(expState, { kayu: 50, besi: 50 });

  const h = createFase4Harness(
    [{ userJid: USER_A, level: 50, rpgState: serializeRpgState(expState) }],
    { intValue: (_min, max) => max, chanceValue: true },
  );
  const rpg = new RpgInfiniteService(h.profileRepo, h.txRepo, h.random, h.db);
  const econ = new RpgEconomyService(h.profileRepo, h.txRepo, h.random, h.db);

  const expClaim = await rpg.claimPetExpedition(GROUP_JID, USER_A, new Date(nowMs));
  assert.ok((expClaim.itemsFound.batutempa ?? 0) >= 1);
  assert.ok((expClaim.itemsFound.jampasir ?? 0) >= 1);

  // Gather XP cap opened from Lv.15 -> Lv.30: 65 + 30*5 = 215 base XP
  const gatherRes = await rpg.runGathering(GROUP_JID, USER_A, "nebang", new Date(nowMs));
  assert.equal(gatherRes.toolBonusPercent, 230);
  assert.ok(gatherRes.xpGained >= 215);
  assert.ok((gatherRes.itemsGained.batutempa ?? 0) >= 1);

  // .nambang uses Pickaxe Lv.30 (+230%) + Kyubi (+20%) scaling & drops
  const nambangRes = await econ.runJob(GROUP_JID, USER_A, "nambang", new Date(nowMs));
  assert.ok(nambangRes.moneyGained > 2_000_000n);
  assert.match(nambangRes.story, /Vein Seeker/i);
});

void test("Fase 4 Part M: Fixed Boss Evolved, Dungeon [BERSERK] beatable with Enchant, World Boss pool & 3 Solo Endgame Bosses", async () => {
  const nowMs = 1_786_200_000_000;

  // 1. Fixed Evolved Phase ranges + World Boss pool Rp 45 Jt - Rp 180 Jt
  const nagaEvo = BOSS_FIGHT_SPECS.naga.evolvePhase;
  const phonixEvo = BOSS_FIGHT_SPECS.phonix.evolvePhase;
  assert.ok(nagaEvo);
  assert.ok(phonixEvo);
  assert.equal(nagaEvo.evolvedPowerMin, 1_350);
  assert.equal(nagaEvo.evolvedPowerMax, 1_750);
  assert.equal(phonixEvo.evolvedPowerMin, 1_950);
  assert.equal(phonixEvo.evolvedPowerMax, 2_550);
  for (const wb of WORLD_BOSS_CATALOG) {
    assert.ok(wb.rewardPool >= 45_000_000n && wb.rewardPool <= 180_000_000n);
  }
  assert.equal(INFINITE_RPG_COOLDOWNS_MS.fight_titan, 2 * 60 * 60 * 1000);
  assert.equal(INFINITE_RPG_COOLDOWNS_MS.fight_monarch, 3 * 60 * 60 * 1000);
  assert.equal(INFINITE_RPG_COOLDOWNS_MS.fight_overlord, 4 * 60 * 60 * 1000);

  // 2. Dungeon [BERSERK] beatable when team equips Boss Slayer / Stage 5 Pets -> +40% loot + Guaranteed Crate!
  let endgameState = createDefaultRpgState();
  endgameState = withToolState(endgameState, "sword", {
    level: 30,
    durability: 100,
    enchant: { id: "boss_slayer", tier: "mythic" },
  });
  endgameState = withToolState(endgameState, "armor", {
    level: 30,
    durability: 100,
    enchant: { id: "thorns", tier: "mythic" },
  });
  endgameState = withPetState(endgameState, "phonix", { level: 50, exp: 0, hunger: 100, stage: 5 });
  endgameState.skills.str = 50;
  endgameState.skills.agi = 50;

  const hDng = createFase4Harness(
    [
      { userJid: USER_A, level: 70, rpgState: serializeRpgState(endgameState) },
      { userJid: USER_B, level: 70, rpgState: serializeRpgState(endgameState) },
    ],
    { intValue: (_min, max) => max, chanceValue: true },
  );
  const groupSvc = new RpgGroupInteractionService(
    hDng.profileRepo,
    hDng.txRepo,
    hDng.random,
    hDng.db,
  );
  await groupSvc.createOrInspectDungeonLobby(GROUP_JID, USER_A, nowMs);
  await groupSvc.joinDungeonLobby(GROUP_JID, USER_B, nowMs + 1_000);
  const berserkWin = await groupSvc.startDungeonRaid(GROUP_JID, USER_A, new Date(nowMs + 2_000));
  assert.equal(berserkWin.berserk, true);
  assert.equal(berserkWin.won, true);
  assert.ok(berserkWin.teamPower > berserkWin.bossPower);
  assert.equal(berserkWin.members[0]?.crateGained, "mythic");

  // 3. World Boss impossible to 1-hit even with Mythic Set + Boss Slayer Mythic, while giving direct hitMoneyGained!
  const raidSvc = new RaidFarmBuffBountyService(
    hDng.profileRepo,
    hDng.txRepo,
    { intBetween: (_m, max) => max, chance: () => false },
    hDng.db,
  );
  const wbHit = await raidSvc.attackWorldBoss(GROUP_JID, USER_A, nowMs);
  assert.ok(wbHit.damageDealt > WORLD_BOSS_MAX_DAMAGE_PER_HIT);
  assert.ok(wbHit.damageDealt < 15_000, "Must never 1-hit 75k-250k HP World Boss");
  assert.ok(wbHit.hitMoneyGained > 0n);

  // 4. 3 Solo Endgame Bosses (titan / monarch / overlord) gear gating + rewards + Hourglass reset
  let lowGear = createDefaultRpgState();
  lowGear = withToolState(lowGear, "sword", { level: 10, durability: 100 });
  lowGear = withToolState(lowGear, "armor", { level: 10, durability: 100 });
  let fullEndgame = {
    ...endgameState,
    items: { ...endgameState.items, jampasir: 1 },
  };
  fullEndgame = withUpdatedCooldown(fullEndgame, "adventure", nowMs);

  // chanceValue: false verifies -2 Durability Mastery wear on Lv.30 without 0-wear lucky trigger
  const hSolo = createFase4Harness(
    [
      { userJid: USER_A, level: 80, rpgState: serializeRpgState(fullEndgame) },
      { userJid: USER_B, level: 40, rpgState: serializeRpgState(lowGear) },
    ],
    { intValue: (_min, max) => max, chanceValue: false },
  );
  const soloRpg = new RpgInfiniteService(hSolo.profileRepo, hSolo.txRepo, hSolo.random, hSolo.db);

  // Low gear blocked from Titan (requires min Lv.15)
  await assert.rejects(() => soloRpg.fightBoss(GROUP_JID, USER_B, "titan", new Date(nowMs)), /Lv\.15/);

  // Endgame clears Tier 7 Titan, Tier 8 Monarch, and Tier 9 Overlord cleanly!
  const titanRes = await soloRpg.fightBoss(GROUP_JID, USER_A, "titan", new Date(nowMs));
  assert.equal(titanRes.won, true);
  assert.equal(titanRes.crateGained, null); // chanceValue=false -> tidak drop random crate, tapi material tetap dapat
  assert.ok((titanRes.materialsGained?.berlian ?? 0) >= 1);
  assert.equal(titanRes.swordDurabilityAfter, 98); // Durability Mastery Lv.21-30: -2 wear (bukan -6!)

  // Restore HP between consecutive boss challenges
  const pA = hSolo.profiles.get(USER_A);
  assert.ok(pA);
  pA.rpgState = serializeRpgState({ ...parseRpgState(pA.rpgState), hp: 100 });

  const monarchRes = await soloRpg.fightBoss(GROUP_JID, USER_A, "monarch", new Date(nowMs + 10_000));
  assert.equal(monarchRes.won, true);
  assert.equal(monarchRes.bossPower, SOLO_ENDGAME_BOSS_SPECS.monarch.powerMax);
  assert.ok((monarchRes.materialsGained?.emas ?? 0) >= 3);

  pA.rpgState = serializeRpgState({ ...parseRpgState(pA.rpgState), hp: 100 });

  const overlordRes = await soloRpg.fightBoss(GROUP_JID, USER_A, "chronos", new Date(nowMs + 20_000));
  assert.equal(overlordRes.won, true);
  assert.equal(overlordRes.crateGained, "mythic"); // Guaranteed crate fallback saat chance=false; Legendary saat chance roll kena
  assert.ok((overlordRes.materialsGained?.batutempa ?? 0) >= 1);
  assert.ok(overlordRes.moneyGained >= 45_000_000n);

  // Cooldown 4 jam blocks repeat Overlord, Jam Pasir resets it, lalu chanceValue=true memberi Guaranteed Legendary Crate!
  await assert.rejects(
    () => soloRpg.fightBoss(GROUP_JID, USER_A, "overlord", new Date(nowMs + 60_000)),
    /menantang lagi dalam/i,
  );
  const resetOverlord = await soloRpg.useAlchemyItem(
    GROUP_JID,
    USER_A,
    "jampasir",
    "fightoverlord",
    1,
    new Date(nowMs + 60_000),
  );
  assert.equal(resetOverlord.resetActionLabel, ".fightoverlord");

  pA.rpgState = serializeRpgState({
    ...parseRpgState(pA.rpgState),
    hp: 100,
  });
  const luckyRpg = new RpgInfiniteService(
    hSolo.profileRepo,
    hSolo.txRepo,
    { intBetween: (_m, max) => max, chance: () => true },
    hSolo.db,
  );
  const luckyOverlord = await luckyRpg.fightBoss(GROUP_JID, USER_A, "overlord", new Date(nowMs + 70_000));
  assert.equal(luckyOverlord.won, true);
  assert.equal(luckyOverlord.crateGained, "legendary");

  // Command routing, .fight overview, & .carifitur search
  assert.equal(commandRouter.has("fight"), true);
  assert.equal(commandRouter.has("fighttitan"), true);
  assert.equal(commandRouter.has("fightmonarch"), true);
  assert.equal(commandRouter.has("fightoverlord"), true);
  assert.equal(commandRouter.has("fightchronos"), true);
  assert.equal(
    menuService.getSearchableCatalog().some((e) => e.primaryCommand === "fighttitan"),
    true,
  );

  const origOverview = rpgInfiniteService.getSoloBossOverview.bind(rpgInfiniteService);
  rpgInfiniteService.getSoloBossOverview = () =>
    soloRpg.getSoloBossOverview(GROUP_JID, USER_A, new Date(nowMs));
  try {
    const listCtx = buildCommandContext({ commandName: "fight", args: [] });
    await commandRouter.handle(listCtx);
    assert.match(listCtx.replies[0] ?? "", /Abyssal Titan/);
    assert.match(listCtx.replies[0] ?? "", /Chronos Overlord/);
  } finally {
    rpgInfiniteService.getSoloBossOverview = origOverview;
  }

  // 5. Korupsi & Megakorupsi rebalance: reward jauh lebih layak + Pengacara -35% OTT denda
  let korState = createDefaultRpgState();
  korState = withPetState(korState, "kyubi", { level: 40, exp: 0, hunger: 100, stage: 5 });
  korState = {
    ...korState,
    insurances: { ...korState.insurances, pengacara: nowMs + 86_400_000 },
  };
  const hKorWin = createFase4Harness(
    [{ userJid: USER_A, level: 50, moneyBalance: 50_000_000n, rpgState: serializeRpgState(korState) }],
    { intValue: (min) => min, chanceValue: true },
  );
  const econKorWin = new RpgEconomyService(hKorWin.profileRepo, hKorWin.txRepo, hKorWin.random, hKorWin.db);
  const megaWin = await econKorWin.runCorruption(GROUP_JID, USER_A, true, new Date(nowMs));
  assert.equal(megaWin.success, true);
  assert.ok(megaWin.amountDelta >= 14_000_000n);
  assert.equal(megaWin.crateGained, "mythic");

  const hKorLose = createFase4Harness(
    [{ userJid: USER_A, level: 50, moneyBalance: 100_000_000n, rpgState: serializeRpgState(korState) }],
    { intValue: (min) => min, chanceValue: false },
  );
  const econKorLose = new RpgEconomyService(
    hKorLose.profileRepo,
    hKorLose.txRepo,
    hKorLose.random,
    hKorLose.db,
  );
  const korOttLawyer = await econKorLose.runCorruption(GROUP_JID, USER_A, false, new Date(nowMs));
  assert.equal(korOttLawyer.success, false);
  // Max fine Rp 5 Jt dikurangi diskon -35% Asuransi Pengacara Elit -> -Rp 3.250.000
  assert.equal(korOttLawyer.amountDelta, -3_250_000n);
  assert.equal(korOttLawyer.lawyerDiscounted, true);
  assert.equal(korOttLawyer.jailMinutes, 8);
});

void test("Fase 4+: Multi-pet corruption syndicate boosts rates, jackpot tiers & all 6 species perks", async () => {
  const nowMs = Date.UTC(2026, 10, 29, 12, 0, 0);
  const emptySynergy = resolveCorruptionPetSynergy(createDefaultRpgState());
  assert.equal(emptySynergy.ownedCount, 0);
  assert.equal(emptySynergy.bonusTriggerChance, 0);
  assert.equal(emptySynergy.successRateBonus, 0);

  // 1 pet (Kucing St.2) vs 3 pets vs 6 evolved pets (St.5)
  const onePetState = withPetState(createDefaultRpgState(), "kucing", {
    level: 25,
    exp: 0,
    hunger: 100,
    stage: 2,
  });
  const oneSynergy = resolveCorruptionPetSynergy(onePetState);
  assert.equal(oneSynergy.ownedCount, 1);

  let threePetsState = onePetState;
  threePetsState = withPetState(threePetsState, "centaur", { level: 25, exp: 0, hunger: 100, stage: 2 });
  threePetsState = withPetState(threePetsState, "griffin", { level: 25, exp: 0, hunger: 100, stage: 2 });
  const threeSynergy = resolveCorruptionPetSynergy(threePetsState);
  assert.equal(threeSynergy.ownedCount, 3);
  assert.ok(threeSynergy.successRateBonus > oneSynergy.successRateBonus);
  assert.ok(threeSynergy.bonusTriggerChance > oneSynergy.bonusTriggerChance);
  assert.ok(threeSynergy.tier2Chance > oneSynergy.tier2Chance);
  assert.ok(threeSynergy.tier3Chance > oneSynergy.tier3Chance);

  let fullSquadState = createDefaultRpgState();
  for (const petKey of PET_TYPES) {
    fullSquadState = withPetState(fullSquadState, petKey, {
      level: 50,
      exp: 0,
      hunger: 100,
      stage: 5,
    });
  }
  const fullSynergy = resolveCorruptionPetSynergy(fullSquadState);
  assert.equal(fullSynergy.ownedCount, 6);
  assert.equal(fullSynergy.totalStage, 30);
  assert.ok(fullSynergy.bonusTriggerChance > threeSynergy.bonusTriggerChance);
  assert.ok(fullSynergy.tier3Chance > threeSynergy.tier3Chance);
  assert.ok(fullSynergy.successRateBonus > threeSynergy.successRateBonus);
  // Phonix ada di squad, tapi Kyubi (+20%) & Kucing (+30% Crate) tetap aktif berbarengan!
  assert.equal(fullSynergy.kyubiMoneyPct, 20);
  assert.equal(fullSynergy.centaurMoneyPct, 12);
  assert.equal(fullSynergy.nagaMoneyPct, 12);
  assert.equal(fullSynergy.phonixXpPct, 50);
  assert.equal(fullSynergy.kucingCrateBonus, 0.3);

  // Run .megakorupsi WIN dengan full 6 pet St.5 + chanceValue: true -> Jackpot Sindikat (+60%) + Emas & Berlian Naga
  const hWin = createFase4Harness(
    [
      {
        userJid: USER_A,
        level: 1, // scale 1.0x agar mudah verifikasi exact math
        moneyBalance: 10_000_000n,
        rpgState: serializeRpgState(fullSquadState),
      },
    ],
    { intValue: (min) => min, chanceValue: true },
  );
  const econWin = new RpgEconomyService(hWin.profileRepo, hWin.txRepo, hWin.random, hWin.db);
  const winRes = await econWin.runCorruption(GROUP_JID, USER_A, true, new Date(nowMs));
  assert.equal(winRes.success, true);
  // Guaranteed: 20 + 12 + 12 = +44%, Jackpot Sindikat = +60% -> total +104% of 14.000.000 = 28.560.000
  assert.equal(winRes.amountDelta, 28_560_000n);
  // Phonix +50% dari base 480 XP -> 720 XP
  assert.equal(winRes.xpGained, 720);
  assert.equal(winRes.crateGained, "mythic");
  assert.ok(winRes.itemsGained?.some((item) => item.id === "emas" && item.qty >= 1));
  assert.ok(winRes.itemsGained?.some((item) => item.id === "berlian" && item.qty === 1));
  assert.ok(winRes.perkNote?.includes("JACKPOT SINDIKAT"));
  assert.ok(winRes.perkNote?.includes("Kyubi +20%"));
  assert.ok(winRes.perkNote?.includes("Centaur +12%"));
  assert.ok(winRes.perkNote?.includes("Naga +12%"));
  const updatedWinState = parseRpgState(hWin.profiles.get(USER_A)?.rpgState);
  assert.ok(updatedWinState.items.emas >= 1);
  assert.ok(updatedWinState.items.berlian >= 1);

  // Run .megakorupsi OTT dengan full 6 pet St.5 -> Griffin -18% denda, Centaur -4m tahanan (20->16m), Phonix +25 XP
  const hLose = createFase4Harness(
    [
      {
        userJid: USER_A,
        level: 50,
        moneyBalance: 100_000_000n,
        rpgState: serializeRpgState(fullSquadState),
      },
    ],
    { intValue: (min) => min, chanceValue: false },
  );
  const econLose = new RpgEconomyService(hLose.profileRepo, hLose.txRepo, hLose.random, hLose.db);
  const loseRes = await econLose.runCorruption(GROUP_JID, USER_A, true, new Date(nowMs));
  assert.equal(loseRes.success, false);
  // Max fine 18M dikurangi Griffin St.5 (-18%) = 14.760.000
  assert.equal(loseRes.amountDelta, -14_760_000n);
  assert.equal(loseRes.jailMinutes, 16);
  assert.equal(loseRes.xpGained, 50);
  assert.ok(loseRes.perkNote?.includes("Griffin -18%"));
  assert.ok(loseRes.perkNote?.includes("Centaur -4m"));
  assert.ok(loseRes.perkNote?.includes("Phonix +25 XP"));
});

void test("Fase 4+: CSPRNG Random-Walk market prices are unpredictable, jittered, stock hours 06-23 WIB & exchange taxes", async () => {
  resetDynamicMarketsForTests();
  const baseTimeMs = Date.UTC(2026, 10, 29, 4, 0, 0); // 11:00 WIB (bursa saham buka)

  // Two fresh runs at identical timestamp diverge (CSPRNG, bukan Math.sin deterministik)
  const c1 = getCryptoMarketOverviewAt(new Date(baseTimeMs));
  const c1SameWindow = getCryptoMarketOverviewAt(new Date(baseTimeMs + 30_000));
  assert.deepEqual(
    c1.quotes.map((q) => q.price),
    c1SameWindow.quotes.map((q) => q.price),
    "Harga dalam window yang sama harus konsisten untuk semua member",
  );
  assert.ok(c1.nextRefreshMs >= 12 * 60_000 && c1.nextRefreshMs <= 20 * 60_000);

  resetDynamicMarketsForTests();
  const c2 = getCryptoMarketOverviewAt(new Date(baseTimeMs));
  const anyInitialDiff = c1.quotes.some((q, idx) => q.price !== c2.quotes[idx]?.price);
  assert.ok(anyInitialDiff, "Reset CSPRNG pada timestamp sama harus menghasilkan seri harga acak berbeda");

  // Stock & Commodity jitter intervals (di jam buka 11:00 WIB)
  const stockOv = getStockMarketOverviewAt(new Date(baseTimeMs));
  assert.equal(stockOv.session.isOpen, true);
  assert.ok(stockOv.nextRefreshMs >= 25 * 60_000 && stockOv.nextRefreshMs <= 40 * 60_000);
  const stockNext = getStockMarketOverviewAt(new Date(baseTimeMs + stockOv.nextRefreshMs + 5_000));
  assert.ok(
    stockNext.quotes.some((q, idx) => q.lotPrice !== stockOv.quotes[idx]?.lotPrice),
    "Setelah melewati nextRefreshMs saat bursa buka, harga saham harus bergerak acak",
  );

  const commodityOv = getCommodityMarketQuotesAt(baseTimeMs);
  assert.ok(commodityOv.nextRefreshMs >= 12 * 60_000 && commodityOv.nextRefreshMs <= 20 * 60_000);

  // Validasi batas jam operasional Bursa Saham (06:00 - 23:00 WIB; 23:00 - 06:00 WIB tutup)
  const wib0559 = new Date("2026-11-29T05:59:59+07:00");
  const wib0600 = new Date("2026-11-29T06:00:00+07:00");
  const wib2259 = new Date("2026-11-29T22:59:59+07:00");
  const wib2300 = new Date("2026-11-29T23:00:00+07:00");
  const wibNext0200 = new Date("2026-11-30T02:00:00+07:00");
  assert.equal(resolveStockMarketSession(wib0559).isOpen, false);
  assert.equal(resolveStockMarketSession(wib0600).isOpen, true);
  assert.equal(resolveStockMarketSession(wib2259).isOpen, true);
  assert.equal(resolveStockMarketSession(wib2300).isOpen, false);
  assert.equal(resolveStockMarketSession(wibNext0200).isOpen, false);
  assert.equal(resolveStockMarketSession(wibNext0200).nextTransitionMs, 4 * 60 * 60 * 1_000);

  // Verifikasi fee bursa Saham saat buka + penolakan saat tutup + harga saham beku saat tutup (Crypto tetap 24 jam)
  const hEx = createFase4Harness(
    [{ userJid: USER_A, moneyBalance: 500_000_000n, level: 20 }],
    { treasury: 10_000_000n },
  );
  const redeemRepoMock = {
    findByGroupAndCode: () => Promise.resolve(null),
    listByGroup: () => Promise.resolve([]),
    create: () => Promise.reject(new Error("unused")),
    updateClaimedBy: () => Promise.reject(new Error("unused")),
  };
  const cryptoSvc = new CryptoMarketService(hEx.profileRepo, hEx.txRepo, hEx.db);
  const expSvc = new RpgExpansionService(
    hEx.profileRepo,
    hEx.txRepo,
    redeemRepoMock,
    cryptoSvc,
    hEx.db,
  );
  const tradeTime = new Date(baseTimeMs + 10_000);
  const stockBuy = await expSvc.buyStock(GROUP_JID, USER_A, "BBCA", 10, tradeTime);
  assert.equal(stockBuy.feeAmount, stockBuy.grossMoney / 100n);
  assert.equal(stockBuy.totalMoney, stockBuy.grossMoney + stockBuy.feeAmount);

  const stockSell = await expSvc.sellStock(GROUP_JID, USER_A, "BBCA", "all", tradeTime);
  assert.equal(stockSell.sellTaxBps, 1200);
  assert.equal(stockSell.exchangeFee, (stockSell.grossMoney * 1200n) / 10_000n);
  assert.equal(stockSell.totalMoney, stockSell.grossMoney - stockSell.feeAmount);
  // Instant flip dalam window yang sama rugi biaya bursa + pajak scalp (1% beli + 12% jual)
  assert.ok(stockSell.currentMoney < 500_000_000n);
  assert.equal(
    hEx.getTenant().treasuryBalance,
    10_000_000n + stockBuy.feeAmount + stockSell.feeAmount,
  );

  // Jam 22:59 WIB masih bisa beli saham
  const lateBuy = await expSvc.buyStock(GROUP_JID, USER_A, "BBCA", 1, wib2259);
  assert.equal(lateBuy.remainingLots, 1);

  // Di luar jam bursa (23:00 & 02:00 WIB): .belisaham & .jualsaham ditolak, harga saham beku
  await assert.rejects(
    () => expSvc.buyStock(GROUP_JID, USER_A, "BBCA", 1, wib2300),
    /TUTUP.*06:00 – 23:00/,
  );
  await assert.rejects(
    () => expSvc.sellStock(GROUP_JID, USER_A, "BBCA", 1, wibNext0200),
    /TUTUP.*06:00 – 23:00/,
  );
  const closeSnap = getStockMarketOverviewAt(wib2300);
  const nightSnap = getStockMarketOverviewAt(wibNext0200);
  assert.deepEqual(
    closeSnap.quotes.map((q) => q.lotPrice),
    nightSnap.quotes.map((q) => q.lotPrice),
    "Harga saham harus beku di harga penutupan saat bursa tutup",
  );

  // Crypto tetap buka 24 jam (jam 02:00 WIB dini hari tetap bisa transaksi)
  const nightCryptoBuy = await cryptoSvc.buyCrypto(GROUP_JID, USER_A, "BTC", 1, wibNext0200);
  assert.equal(nightCryptoBuy.units, 1);
  const nightPortfolio = await expSvc.getFullPortfolio(GROUP_JID, USER_A, wibNext0200);
  assert.ok(nightPortfolio.totalCryptoValue > 0n);
});

void test("Dungeon rebalance: power-scaled rewards, Solo [BERSERK] mythic crate + multi-pet synergy & materials", async () => {
  const nowMs = 1_786_900_000_000;

  // 1. Power scaling & anti-inflation cap
  assert.equal(computeDungeonPowerBonusPct(150), 15);
  assert.equal(computeDungeonPowerBonusPct(1_000), 100);
  assert.equal(computeDungeonPowerBonusPct(3_000), 200);
  assert.equal(computeDungeonPowerBonusPct(10_000), 280);

  // 2. Multi-pet synergy works across all owned evolved pets (Phonix featured does not hide Kyubi/Kucing/Griffin)
  let endgameSolo = createDefaultRpgState();
  endgameSolo = withToolState(endgameSolo, "sword", {
    level: 30,
    durability: 100,
    enchant: { id: "boss_slayer", tier: "mythic" },
  });
  endgameSolo = withToolState(endgameSolo, "armor", {
    level: 30,
    durability: 100,
    enchant: { id: "thorns", tier: "mythic" },
  });
  endgameSolo = withPetState(endgameSolo, "phonix", { level: 50, exp: 0, hunger: 100, stage: 5 });
  endgameSolo = withPetState(endgameSolo, "kyubi", { level: 50, exp: 0, hunger: 100, stage: 5 });
  endgameSolo = withPetState(endgameSolo, "kucing", { level: 50, exp: 0, hunger: 100, stage: 5 });
  endgameSolo = withPetState(endgameSolo, "griffin", { level: 50, exp: 0, hunger: 100, stage: 5 });
  endgameSolo = withPetState(endgameSolo, "naga", { level: 50, exp: 0, hunger: 100, stage: 5 });
  endgameSolo.skills.str = 50;
  endgameSolo.skills.agi = 50;

  const synergy = resolveDungeonPetSynergy(endgameSolo);
  assert.equal(synergy.phonixXpPct, 70);
  assert.equal(synergy.kyubiMoneyPct, 38);
  assert.equal(synergy.kucingDropBonus, 0.2);
  assert.equal(synergy.griffinMitPct, 28);
  assert.ok(synergy.nagaMaterialBonusChance > 0.2);

  // 3. Endgame Solo [BERSERK] earns sensible 60M+ reward, guaranteed mythic crate, and rare materials
  const capturedTxLogs: { note?: string; amount?: bigint }[] = [];
  const hSoloBerserk = createFase4Harness(
    [{ userJid: USER_A, level: 1000, rpgState: serializeRpgState(endgameSolo) }],
    { intValue: (_min, max) => max, chanceValue: true },
  );
  const soloSvc = new RpgGroupInteractionService(
    hSoloBerserk.profileRepo,
    {
      create: async (entry: { note?: string; amount?: bigint }) => {
        capturedTxLogs.push(entry);
        return {};
      },
    } as never,
    hSoloBerserk.random,
    hSoloBerserk.db,
  );
  await soloSvc.createOrInspectDungeonLobby(GROUP_JID, USER_A, nowMs);
  const soloBerserk = await soloSvc.startDungeonRaid(GROUP_JID, USER_A, new Date(nowMs + 1_000));
  assert.equal(soloBerserk.berserk, true);
  assert.equal(soloBerserk.won, true);
  assert.equal(soloBerserk.members.length, 1);
  const soloMember = soloBerserk.members[0];
  assert.ok(soloMember);
  assert.ok(soloMember.moneyGained >= 60_000_000n && soloMember.moneyGained <= 400_000_000n);
  assert.equal(soloMember.crateGained, "mythic");
  assert.ok((soloMember.itemsGained.emas ?? 0) >= 4);
  assert.ok((soloMember.itemsGained.berlian ?? 0) >= 2);
  assert.ok((soloMember.itemsGained.ramuanpet ?? 0) >= 1);
  assert.equal(soloMember.itemsGained.batutempa, 1);
  assert.equal(capturedTxLogs.at(-1)?.note, "dungeon_berserk_clear");

  const savedSoloProfile = await hSoloBerserk.profileRepo.findOrCreate(GROUP_JID, USER_A);
  const savedSoloState = parseRpgState(savedSoloProfile.rpgState);
  assert.equal(savedSoloState.crates.mythic, 1);
  assert.ok((savedSoloState.items.emas ?? 0) >= 4);
  assert.ok((savedSoloState.items.berlian ?? 0) >= 2);

  // 4. Mid-Game Trio Normal (~Gear Lv.8, Boss Power ~400/member) remains well-proportioned below Solo Berserk endgame
  let midGame = createDefaultRpgState();
  midGame = withToolState(midGame, "sword", { level: 8, durability: 100 });
  midGame = withToolState(midGame, "armor", { level: 8, durability: 100 });
  const hMidTrio = createFase4Harness(
    [
      { userJid: USER_A, level: 25, rpgState: serializeRpgState(midGame) },
      { userJid: USER_B, level: 25, rpgState: serializeRpgState(midGame) },
      { userJid: "628333@s.whatsapp.net", level: 25, rpgState: serializeRpgState(midGame) },
    ],
    {
      intValue: (min, max) => Math.floor((min + max) / 2),
      chanceValue: false,
    },
  );
  const trioSvc = new RpgGroupInteractionService(
    hMidTrio.profileRepo,
    hMidTrio.txRepo,
    hMidTrio.random,
    hMidTrio.db,
  );
  await trioSvc.createOrInspectDungeonLobby(GROUP_JID, USER_A, nowMs);
  await trioSvc.joinDungeonLobby(GROUP_JID, USER_B, nowMs + 500);
  await trioSvc.joinDungeonLobby(GROUP_JID, "628333@s.whatsapp.net", nowMs + 800);
  const midTrioRes = await trioSvc.startDungeonRaid(GROUP_JID, USER_A, new Date(nowMs + 1_500));
  assert.equal(midTrioRes.berserk, false);
  assert.equal(midTrioRes.won, true);
  assert.equal(midTrioRes.members.length, 3);
  const trioGain = midTrioRes.members[0]?.moneyGained ?? 0n;
  assert.ok(trioGain >= 10_000_000n && trioGain <= 25_000_000n);
  assert.ok(soloMember.moneyGained > trioGain * 3n);
});
