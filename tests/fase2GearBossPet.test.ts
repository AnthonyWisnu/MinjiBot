import assert from "node:assert/strict";
import test from "node:test";
import type { GroupMemberProfile, TenantGroup } from "@prisma/client";

import { commandRouter } from "../src/commands";
import { menuService } from "../src/services/menu/menu.service";
import {
  RaidFarmBuffBountyService,
  WORLD_BOSS_CATALOG,
  WORLD_BOSS_MAX_DAMAGE_PER_HIT,
} from "../src/services/rpg/raidFarmBuffBounty.service";
import {
  getNextPetEvolutionSpec,
  getPetDisplayName,
  getToolUpgradeRequirements,
  TOOL_ENCHANT_MATERIALS,
  TOOL_ENCHANT_MONEY_COST,
} from "../src/services/rpg/rpgCatalog";
import {
  RPG_COOLDOWNS_MS,
  RpgEconomyService,
} from "../src/services/rpg/rpgEconomy.service";
import { RpgGroupInteractionService } from "../src/services/rpg/rpgGroupInteraction.service";
import {
  calculatePlayerCombatPower,
  ENCHANT_MIN_TOOL_LEVEL,
  INFINITE_RPG_COOLDOWNS_MS,
  MAX_PET_STAGE,
  MAX_TOOL_LEVEL,
  RpgInfiniteService,
  rpgInfiniteService,
} from "../src/services/rpg/rpgInfinite.service";
import {
  computeArmorDamageReductionRate,
  createDefaultRpgState,
  getPetPowerMultiplier,
  parseRpgState,
  serializeRpgState,
  withItemsDelta,
  withPetState,
  withToolState,
  withToolsDurabilityDelta,
} from "../src/services/rpg/rpgState";
import { buildCommandContext, buildMemberProfile, buildTenantGroup } from "./helpers/factories";

const GROUP_JID = "120363999000222222@g.us";
const USER_A = "628111000222@s.whatsapp.net";
const USER_B = "628222000333@s.whatsapp.net";

function createFase2Harness(
  seeds: Partial<GroupMemberProfile>[],
  opts: { intMode?: "min" | "max"; chanceValue?: boolean } = {},
) {
  const profiles = new Map<string, GroupMemberProfile>();
  let treasuryBalance = 20_000_000_000_000n;
  let worldBossState: unknown = null;
  let seq = 1;

  for (const seed of seeds) {
    const built = buildMemberProfile({
      id: seed.id ?? `p_${String(seq++)}`,
      groupJid: seed.groupJid ?? GROUP_JID,
      userJid: seed.userJid ?? USER_A,
      level: seed.level ?? 35,
      experience: seed.experience ?? 25_000,
      moneyBalance: seed.moneyBalance ?? 500_000_000n,
      totalMoneyEarned: seed.totalMoneyEarned ?? 500_000_000n,
      ...seed,
    });
    profiles.set(built.userJid, built);
  }

  const findOrCreate = (groupJid: string, userJid: string): Promise<GroupMemberProfile> => {
    const existing = profiles.get(userJid);
    if (existing) return Promise.resolve(existing);
    const created = buildMemberProfile({
      id: `p_${String(seq++)}`,
      groupJid,
      userJid,
      moneyBalance: 100_000_000n,
      totalMoneyEarned: 100_000_000n,
    });
    profiles.set(userJid, created);
    return Promise.resolve(created);
  };

  const findByGroupAndUser = (
    _groupJid: string,
    userJid: string,
  ): Promise<GroupMemberProfile | null> => Promise.resolve(profiles.get(userJid) ?? null);

  const applyMutation = (target: GroupMemberProfile, data: Record<string, unknown>) => {
    const next = { ...target };
    for (const k of ["moneyBalance", "bankBalance", "totalMoneyEarned"] as const) {
      const val = data[k] as { increment?: bigint; decrement?: bigint } | bigint | undefined;
      if (typeof val === "bigint") next[k] = val;
      else if (val && typeof val === "object") {
        if (val.increment !== undefined) next[k] += val.increment;
        if (val.decrement !== undefined) next[k] -= val.decrement;
      }
    }
    const xpVal = data.experience as { increment?: number } | number | undefined;
    if (typeof xpVal === "number") next.experience = xpVal;
    else if (xpVal && typeof xpVal === "object" && xpVal.increment !== undefined) {
      next.experience += xpVal.increment;
    }
    if ("rpgState" in data) {
      next.rpgState = data.rpgState as GroupMemberProfile["rpgState"];
    }
    profiles.set(next.userJid, next);
    return next;
  };

  const tx = {
    groupMemberProfile: {
      update: (args: { where: { id: string }; data: Record<string, unknown> }) => {
        const found = [...profiles.values()].find((p) => p.id === args.where.id);
        if (!found) throw new Error("Profile not found");
        return Promise.resolve(applyMutation(found, args.data));
      },
      updateMany: (args: {
        where: { id: string; moneyBalance?: { gte?: bigint } };
        data: Record<string, unknown>;
      }) => {
        const found = [...profiles.values()].find((p) => p.id === args.where.id);
        if (!found) return Promise.resolve({ count: 0 });
        if (args.where.moneyBalance?.gte && found.moneyBalance < args.where.moneyBalance.gte) {
          return Promise.resolve({ count: 0 });
        }
        applyMutation(found, args.data);
        return Promise.resolve({ count: 1 });
      },
      findUniqueOrThrow: (args: { where: { id: string } }) => {
        const found = [...profiles.values()].find((p) => p.id === args.where.id);
        if (!found) throw new Error("Profile not found");
        return Promise.resolve(found);
      },
    },
    tenantGroup: {
      findUnique: () =>
        Promise.resolve({
          ...buildTenantGroup({ groupJid: GROUP_JID, treasuryBalance }),
          worldBossState,
        } as unknown as TenantGroup),
      update: (args: { data: Record<string, unknown> }) => {
        if (typeof args.data.treasuryBalance === "bigint") {
          treasuryBalance = args.data.treasuryBalance;
        }
        if ("worldBossState" in args.data) {
          worldBossState = args.data.worldBossState;
        }
        return Promise.resolve({
          ...buildTenantGroup({ groupJid: GROUP_JID, treasuryBalance }),
          worldBossState,
        } as unknown as TenantGroup);
      },
    },
  };

  const random = {
    intBetween: (min: number, max: number) => (opts.intMode === "max" ? max : min),
    chance: () => opts.chanceValue ?? true,
  };

  const db = {
    $transaction: <T>(fn: (txArg: typeof tx) => Promise<T>): Promise<T> => fn(tx),
  };

  return { profiles, profileRepo: { findOrCreate, findByGroupAndUser }, txRepo: { create: () => Promise.resolve({}) }, random, db };
}

void test("Fase 2/3 Cooldowns: seluruh RPG farming/kerja/fight sesuai batas baru (mulung 4j, kerja/farm/boss min 6j)", async () => {
  assert.equal(RPG_COOLDOWNS_MS.mulung, 4 * 60 * 60 * 1000);
  assert.equal(RPG_COOLDOWNS_MS.kerja, 6 * 60 * 60 * 1000);
  assert.equal(RPG_COOLDOWNS_MS.ojek, 6 * 60 * 60 * 1000);
  assert.equal(RPG_COOLDOWNS_MS.nambang, 6 * 60 * 60 * 1000);
  assert.equal(RPG_COOLDOWNS_MS.berburu, 6 * 60 * 60 * 1000);
  assert.equal(RPG_COOLDOWNS_MS.mancing, 6 * 60 * 60 * 1000);
  assert.equal(INFINITE_RPG_COOLDOWNS_MS.adventure, 6 * 60 * 60 * 1000);
  assert.equal(INFINITE_RPG_COOLDOWNS_MS.nebang, 6 * 60 * 60 * 1000);
  assert.equal(INFINITE_RPG_COOLDOWNS_MS.berkebon, 6 * 60 * 60 * 1000);
  assert.equal(INFINITE_RPG_COOLDOWNS_MS.fight_kucing, 6 * 60 * 60 * 1000);
  assert.equal(INFINITE_RPG_COOLDOWNS_MS.fight_phonix, 9 * 60 * 60 * 1000);

  const h = createFase2Harness([{ userJid: USER_A }]);
  const econ = new RpgEconomyService(h.profileRepo, h.txRepo, h.random, h.db as never);
  const summary = await econ.getCooldownSummary(GROUP_JID, USER_A);
  const byKey = new Map(summary.entries.map((e) => [e.key, e.durationMs]));

  assert.equal(byKey.get("mulung"), 4 * 60 * 60 * 1000);
  assert.equal(byKey.get("kerja"), 6 * 60 * 60 * 1000);
  assert.equal(byKey.get("ojek"), 6 * 60 * 60 * 1000);
  assert.equal(byKey.get("nambang"), 6 * 60 * 60 * 1000);
  assert.equal(byKey.get("adventure"), 6 * 60 * 60 * 1000);
  assert.equal(byKey.get("nebang"), 6 * 60 * 60 * 1000);
  assert.equal(byKey.get("berkebon"), 6 * 60 * 60 * 1000);
  assert.equal(byKey.get("fight_phonix"), 9 * 60 * 60 * 1000);
});

void test("Fase 2/4 Tool Lv.50: progressive biaya Lv.11-50, upgrade sampai Lv.50, dan Pickaxe anti-inflation cap +250%", async () => {
  assert.equal(MAX_TOOL_LEVEL, 50);

  const lv10Req = getToolUpgradeRequirements("sword", 10);
  const lv15Req = getToolUpgradeRequirements("sword", 15);
  const lv30Req = getToolUpgradeRequirements("sword", 30);
  const lv50Req = getToolUpgradeRequirements("sword", 50);
  assert.equal(lv10Req.materials.berlian ?? 0, 0);
  assert.equal(lv15Req.materials.berlian, 1);
  assert.equal(lv30Req.materials.berlian, 1);
  assert.equal(lv50Req.materials.batutempa, 5);
  assert.ok(lv30Req.moneyCost > lv15Req.moneyCost * 3n);

  let st = createDefaultRpgState();
  st = withToolState(st, "sword", { level: 1, durability: 100 });
  st = withItemsDelta(st, { kayu: 20_000, batu: 20_000, besi: 20_000, emas: 5_000, berlian: 1_000, batutempa: 50 });
  const h = createFase2Harness([{ userJid: USER_A, moneyBalance: 50_000_000_000n, rpgState: serializeRpgState(st) as never }]);
  const rpg = new RpgInfiniteService(h.profileRepo, h.txRepo, h.random, h.db);

  const upTo50 = await rpg.upgradeToolBatch(GROUP_JID, USER_A, "sword", "max");
  assert.equal(upTo50.oldLevel, 1);
  assert.equal(upTo50.newLevel, 50);
  assert.equal(upTo50.stoppedReason, "max_level");
  assert.ok(upTo50.totalMoneySpent > 200_000_000n);

  await assert.rejects(() => rpg.upgradeToolBatch(GROUP_JID, USER_A, "sword", 1), /level maksimal/i);

  // Diminishing combat power: Lv.10 (+180), Lv.20 (+330), Lv.30 (+450)
  const baseState = createDefaultRpgState();
  const sw10 = withToolState(baseState, "sword", { level: 10, durability: 100 });
  const sw20 = withToolState(baseState, "sword", { level: 20, durability: 100 });
  const sw30 = withToolState(baseState, "sword", { level: 30, durability: 100 });
  assert.equal(
    calculatePlayerCombatPower(10, sw20) - calculatePlayerCombatPower(10, sw10),
    150,
  );
  assert.equal(
    calculatePlayerCombatPower(10, sw30) - calculatePlayerCombatPower(10, sw20),
    120,
  );

  // Pickaxe Lv.30 capped at +230% money bonus in .nebang and awards emas/berlian
  let pickState = withToolState(createDefaultRpgState(), "pickaxe", { level: 30, durability: 100 });
  pickState = withToolState(pickState, "fishingrod", { level: 25, durability: 100 });
  const hGather = createFase2Harness([{ userJid: USER_A, level: 20, rpgState: serializeRpgState(pickState) as never }]);
  const rpgGather = new RpgInfiniteService(hGather.profileRepo, hGather.txRepo, hGather.random, hGather.db);

  const nebangRes = await rpgGather.runGathering(GROUP_JID, USER_A, "nebang", new Date(1_760_000_000_000));
  assert.equal(nebangRes.toolBonusPercent, 230);
  assert.ok((nebangRes.itemsGained.emas ?? 0) >= 1);
  assert.equal(nebangRes.itemsGained.berlian, 1);

  const kebonRes = await rpgGather.runGathering(GROUP_JID, USER_A, "berkebon", new Date(1_760_000_000_000));
  assert.equal(kebonRes.toolBonusPercent, 215);
  assert.ok((kebonRes.itemsGained.makananpet ?? 0) >= 1);
});

void test("Fase 2 Enchantment (.enchant): min Lv.20 gate, atomicity, preservation, and combat/harvest/thorns effects", async () => {
  assert.equal(ENCHANT_MIN_TOOL_LEVEL, 20);

  let st = createDefaultRpgState();
  st = withToolState(st, "sword", { level: 19, durability: 100 });
  st = withToolState(st, "armor", { level: 22, durability: 100 });
  st = withToolState(st, "pickaxe", { level: 24, durability: 100 });
  st = withToolState(st, "fishingrod", { level: 24, durability: 100 });
  st = withItemsDelta(st, { emas: 60, berlian: 30, besi: 500 });

  const h = createFase2Harness(
    [{ userJid: USER_A, level: 40, moneyBalance: 1_000_000_000n, rpgState: serializeRpgState(st) as never }],
    { intMode: "max", chanceValue: true },
  );
  const rpg = new RpgInfiniteService(h.profileRepo, h.txRepo, h.random, h.db);

  // Blocked below Lv.20
  await assert.rejects(() => rpg.enchantTool(GROUP_JID, USER_A, "sword"), /Lv\.20/);

  // Enchant Armor Lv.22 -> preservation verified cleanly + Sturdy wear & Fortress DR cap <= 58%
  const armorEnchantRes = await rpg.enchantTool(GROUP_JID, USER_A, "armor");
  assert.equal(armorEnchantRes.tier, "mythic");
  assert.equal(armorEnchantRes.moneySpent, TOOL_ENCHANT_MONEY_COST);
  assert.deepEqual(armorEnchantRes.materialsSpent, TOOL_ENCHANT_MATERIALS);

  await rpg.upgradeToolBatch(GROUP_JID, USER_A, "armor", 1);
  const profAfterUp = await h.profileRepo.findByGroupAndUser(GROUP_JID, USER_A);
  assert.ok(profAfterUp);
  const stAfterUp = parseRpgState(profAfterUp.rpgState);
  assert.equal(stAfterUp.tools.armor.enchant?.id, armorEnchantRes.enchantId);

  const sturdyMythic = withToolState(createDefaultRpgState(), "armor", {
    level: 30,
    durability: 100,
    enchant: { id: "sturdy", tier: "mythic" },
  });
  const wornWithSturdy = withToolsDurabilityDelta(sturdyMythic, { armor: -10 });
  assert.equal(wornWithSturdy.tools.armor.durability, 95);

  const fortressState = withToolState(createDefaultRpgState(), "armor", {
    level: 50,
    durability: 100,
    enchant: { id: "fortress", tier: "divine" },
  });
  assert.equal(computeArmorDamageReductionRate(fortressState), 0.58);

  // Boss Slayer & Vampiric active in FightBoss + World Boss
  let bossGear = withToolState(createDefaultRpgState(), "sword", {
    level: 25,
    durability: 100,
    enchant: { id: "boss_slayer", tier: "mythic" },
  });
  bossGear = withToolState(bossGear, "armor", {
    level: 25,
    durability: 100,
    enchant: { id: "fortress", tier: "mythic" },
  });
  bossGear.hp = 90;

  let unenchantGear = withToolState(createDefaultRpgState(), "sword", { level: 25, durability: 100 });
  unenchantGear = withToolState(unenchantGear, "armor", { level: 25, durability: 100 });
  unenchantGear.hp = 90;

  const hBoss = createFase2Harness(
    [
      { userJid: USER_A, level: 40, rpgState: serializeRpgState(bossGear) as never },
      { userJid: USER_B, level: 40, rpgState: serializeRpgState(unenchantGear) as never },
    ],
    { intMode: "min", chanceValue: false },
  );
  const rpgBoss = new RpgInfiniteService(hBoss.profileRepo, hBoss.txRepo, hBoss.random, hBoss.db);
  const slayerFight = await rpgBoss.fightBoss(GROUP_JID, USER_A, "kucing");
  const plainFight = await rpgBoss.fightBoss(GROUP_JID, USER_B, "kucing");
  assert.ok(slayerFight.playerPower > plainFight.playerPower);
  assert.match(slayerFight.enchantNote ?? "", /Boss Slayer/);
  assert.equal(slayerFight.swordDurabilityAfter, 98); // Durability Mastery Lv.21-30: -2 wear (bukan -6!)

  // World Boss Boss Slayer scaling pushes hit past plain cap while unenchanted obeys base cap
  const wbService = new RaidFarmBuffBountyService(
    hBoss.profileRepo,
    hBoss.txRepo,
    { intBetween: (_m, max) => max, chance: () => false },
    hBoss.db,
  );
  const wbPlain = await wbService.attackWorldBoss(GROUP_JID, USER_B, 1_760_100_000_000);
  const wbSlayer = await wbService.attackWorldBoss(GROUP_JID, USER_A, 1_760_100_000_000);
  assert.ok(wbPlain.damageDealt <= Math.round(WORLD_BOSS_MAX_DAMAGE_PER_HIT * 1.25));
  assert.ok(wbSlayer.damageDealt > wbPlain.damageDealt);

  // PvP Thorns reflects extra HP damage onto attacker
  const thornsVictim = withToolState(createDefaultRpgState(), "armor", {
    level: 22,
    durability: 100,
    enchant: { id: "thorns", tier: "mythic" },
  });
  thornsVictim.hp = 100;
  const attacker = withToolState(createDefaultRpgState(), "sword", { level: 30, durability: 100 });
  attacker.hp = 100;
  const hPvp = createFase2Harness(
    [
      { userJid: USER_A, level: 40, moneyBalance: 5_000_000n, rpgState: serializeRpgState(attacker) as never },
      { userJid: USER_B, level: 20, moneyBalance: 50_000_000n, rpgState: serializeRpgState(thornsVictim) as never },
    ],
    { intMode: "max", chanceValue: true },
  );
  const groupSvc = new RpgGroupInteractionService(hPvp.profileRepo, hPvp.txRepo, hPvp.random, hPvp.db);
  const pvpRes = await groupSvc.attackPlayer(GROUP_JID, USER_A, USER_B, new Date(1_760_200_000_000));
  assert.equal(pvpRes.success, true);
  assert.ok(pvpRes.attackerHpAfter < 100, "Thorns armor must reflect HP damage onto attacker");

  // Vein Seeker in .nambang
  const miner = withToolState(createDefaultRpgState(), "pickaxe", {
    level: 25,
    durability: 100,
    enchant: { id: "vein_seeker", tier: "mythic" },
  });
  const hMiner = createFase2Harness([{ userJid: USER_A, rpgState: serializeRpgState(miner) as never }], { intMode: "min", chanceValue: true });
  const econMiner = new RpgEconomyService(hMiner.profileRepo, hMiner.txRepo, hMiner.random, hMiner.db as never);
  const nambangRes = await econMiner.runJob(GROUP_JID, USER_A, "nambang", new Date(1_760_300_000_000));
  assert.match(nambangRes.story, /Vein Seeker/);
  const minerProfAfter = await hMiner.profileRepo.findByGroupAndUser(GROUP_JID, USER_A);
  assert.ok(minerProfAfter);
  const minerAfter = parseRpgState(minerProfAfter.rpgState);
  assert.ok((minerAfter.items.emas ?? 0) >= 1 || (minerAfter.items.berlian ?? 0) >= 1);
});

void test("Fase 2 Pet Evolution Stage 4 (Lv.40) & Stage 5 (Lv.50) + World Boss HP & Enchant command registration", async () => {
  assert.equal(MAX_PET_STAGE, 5);
  assert.equal(getPetPowerMultiplier(4), 2.75);
  assert.equal(getPetPowerMultiplier(5), 3.5);
  assert.equal(getPetDisplayName("phonix", 4), "Solar Radiance Phoenix");
  assert.equal(getPetDisplayName("phonix", 5), "Eternal Genesis Phoenix");

  for (const wb of WORLD_BOSS_CATALOG) {
    assert.ok(wb.maxHp >= 75_000 && wb.maxHp <= 250_000);
  }

  let petState = withPetState(createDefaultRpgState(), "phonix", { level: 39, exp: 0, hunger: 100, stage: 3 });
  petState = withItemsDelta(petState, { emas: 300, berlian: 200, ramuanpet: 50 });

  const h = createFase2Harness([{ userJid: USER_A, moneyBalance: 5_000_000_000n, rpgState: serializeRpgState(petState) as never }]);
  const rpg = new RpgInfiniteService(h.profileRepo, h.txRepo, h.random, h.db);

  // Blocked at Lv.39 for Stage 4 (requires Lv.40)
  await assert.rejects(() => rpg.evolvePet(GROUP_JID, USER_A, "phonix"), /Lv\.40/);

  // Evolve Stage 3 -> Stage 4 at Lv.40
  const prof = await h.profileRepo.findByGroupAndUser(GROUP_JID, USER_A);
  assert.ok(prof);
  const stLv40 = withPetState(parseRpgState(prof.rpgState), "phonix", { level: 40, exp: 0, hunger: 100, stage: 3 });
  prof.rpgState = serializeRpgState(stLv40) as never;

  const evo4 = await rpg.evolvePet(GROUP_JID, USER_A, "phonix");
  assert.equal(evo4.newStage, 4);
  assert.equal(evo4.newName, "Solar Radiance Phoenix");

  // Evolve Stage 4 -> Stage 5 at Lv.50
  const nextSpec5 = getNextPetEvolutionSpec("phonix", 4);
  assert.equal(nextSpec5?.minPetLevel, 50);
  const profAfter4 = await h.profileRepo.findByGroupAndUser(GROUP_JID, USER_A);
  assert.ok(profAfter4);
  const stLv50 = withPetState(parseRpgState(profAfter4.rpgState), "phonix", { level: 50, exp: 0, hunger: 100, stage: 4 });
  profAfter4.rpgState = serializeRpgState(stLv50) as never;

  const evo5 = await rpg.evolvePet(GROUP_JID, USER_A, "phonix");
  assert.equal(evo5.newStage, 5);
  assert.equal(evo5.newName, "Eternal Genesis Phoenix");

  // Stage 5 is maximum
  await assert.rejects(() => rpg.evolvePet(GROUP_JID, USER_A, "phonix"), /Stage 5/);

  // Command routing & menu & search
  assert.equal(commandRouter.has("enchant"), true);
  assert.equal(commandRouter.has("tempa"), true);
  assert.equal(menuService.getSearchableCatalog().some((e) => e.primaryCommand === "enchant"), true);

  const originalOv = rpgInfiniteService.getEnchantOverview.bind(rpgInfiniteService);
  rpgInfiniteService.getEnchantOverview = () => rpg.getEnchantOverview(GROUP_JID, USER_A);
  try {
    const ctx = buildCommandContext({ commandName: "enchant", args: [] });
    await commandRouter.handle(ctx);
    assert.match(ctx.replies[0] ?? "", /TEMPA ENCHANT ALAT/);

    const searchCtx = buildCommandContext({
      commandName: "carifitur",
      args: ["enchant"],
      argsText: "enchant",
      text: ".carifitur enchant",
    });
    await commandRouter.handle(searchCtx);
    assert.match(searchCtx.replies[0] ?? "", /\.enchant/);
  } finally {
    rpgInfiniteService.getEnchantOverview = originalOv;
  }
});
