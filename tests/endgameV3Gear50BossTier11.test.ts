import assert from "node:assert/strict";
import test from "node:test";
import { commandRouter } from "../src/commands";
import {
  applyPrestigeMoneyBoost,
  applyPrestigeXpBoost,
  getPrestigeCost,
  PRESTIGE_BASE_COST,
  PRESTIGE_MAX_LEVEL,
} from "../src/services/rpg/careerPrestigeCatalog";
import { RpgEconomyService } from "../src/services/rpg/rpgEconomy.service";
import {
  RaidFarmBuffBountyService,
  SKILL_SPECS,
  WORLD_BOSS_CATALOG,
} from "../src/services/rpg/raidFarmBuffBounty.service";
import {
  DIVINE_ENCHANT_MIN_TOOL_LEVEL,
  ENCHANT_DIVINE_PITY_THRESHOLD,
  ENCHANT_VAMPIRIC_HEAL,
  getPetExpToNextLevel,
  getToolUpgradeRequirements,
  PET_EVOLUTION_PATHS,
  PET_GRIFFIN_UGD_SAVE_CHANCE,
  PET_PHONIX_REBIRTH_FLARE_CHANCE,
  SHOP_ITEM_MAP,
  SOLO_ENDGAME_BOSS_SPECS,
  TOOL_ENCHANT_CATALOG,
  TOOL_ENCHANT_MONEY_COST,
} from "../src/services/rpg/rpgCatalog";
import {
  calculatePlayerCombatPower,
  MAX_DAILY_SHOP_BATUTEMPA_BUY,
  MAX_DAILY_SHOP_BERLIAN_BUY,
  MAX_TOOL_LEVEL,
  RpgInfiniteService,
} from "../src/services/rpg/rpgInfinite.service";
import {
  computeArmorDamageReductionRate,
  computeBossHpDamage,
  computeSkillAgiCritRate,
  computeSkillChaBonusPct,
  computeSkillIntXpMult,
  computeSkillLukBonusPct,
  computeSkillStrPowerPct,
  createDefaultRpgState,
  getFeaturedPet,
  getSkillUpgradeSpCost,
  getSpentSkillPoints,
  MAX_SKILL_STAT,
  parseRpgState,
  PET_TYPES,
  resolveSetResonance,
  serializeRpgState,
  withItemsDelta,
  withPetState,
  withSkills,
  withToolState,
} from "../src/services/rpg/rpgState";
import { resolveSoloBossRound } from "../src/services/rpg/infinite/combatRules";
import { buildCommandContext } from "./helpers/factories";
import { createFase4Harness, GROUP_JID, USER_A } from "./helpers/balanceBoss.fixture";

function makeMulberry32(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    intBetween: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    chance: (p: number) => next() < p,
  };
}

function withAllSixPets(
  base: ReturnType<typeof createDefaultRpgState>,
  level: number,
  stage: 0 | 1 | 2 | 3 | 4 | 5,
  hunger = 100,
) {
  let st = base;
  for (const pet of PET_TYPES) {
    st = withPetState(st, pet, { level, exp: 0, hunger, stage });
  }
  return st;
}

void test("Tahap 4.1: Gear Lv.50, 60 Berlian/alat, Batu Tempa milestone, Set Lv.40/50, .nambang berlian Lv.10, & Katup Toko", async () => {
  assert.equal(MAX_TOOL_LEVEL, 50);

  let s40 = 0n;
  let s50 = 0n;
  let totalBerlian = 0;
  for (let lv = 2; lv <= MAX_TOOL_LEVEL; lv += 1) {
    const req = getToolUpgradeRequirements("sword", lv);
    if (lv <= 40) s40 += req.moneyCost;
    s50 += req.moneyCost;
    totalBerlian += req.materials.berlian ?? 0;
    if (lv === 35 || lv === 40 || lv === 45 || lv === 50) {
      assert.equal(req.materials.batutempa, 5);
    } else {
      assert.equal(req.materials.batutempa ?? 0, 0);
    }
  }
  assert.equal(s40, 102_996_000n);
  assert.equal(s50, 233_289_000n);
  assert.equal(totalBerlian, 60);

  let set40 = withToolState(createDefaultRpgState(), "sword", { level: 40, durability: 100 });
  set40 = withToolState(set40, "armor", { level: 40, durability: 100 });
  assert.equal(resolveSetResonance(set40).powerBonusPct, 30);

  let set50 = withToolState(createDefaultRpgState(), "sword", { level: 50, durability: 100 });
  set50 = withToolState(set50, "armor", { level: 50, durability: 100 });
  assert.equal(resolveSetResonance(set50).powerBonusPct, 42);
  assert.equal(resolveSetResonance(set50).repairDiscountPct, 45);
  assert.equal(resolveSetResonance(set50).worldBossCapBonusPct, 45);

  const pick9 = withToolState(createDefaultRpgState(), "pickaxe", { level: 9, durability: 100 });
  const pick10 = withToolState(createDefaultRpgState(), "pickaxe", { level: 10, durability: 100 });
  const hMine = createFase4Harness([
    { userJid: USER_A, level: 30, rpgState: serializeRpgState(pick9) },
    { userJid: "628222@s.whatsapp.net", level: 30, rpgState: serializeRpgState(pick10) },
  ], { chanceValue: true, intValue: (min) => min });
  const econ = new RpgEconomyService(hMine.profileRepo, hMine.txRepo, hMine.random, hMine.db);
  const t0 = new Date("2026-12-01T04:00:00Z");
  const r9 = await econ.runJob(GROUP_JID, USER_A, "nambang", t0);
  const r10 = await econ.runJob(GROUP_JID, "628222@s.whatsapp.net", "nambang", t0);
  assert.equal(r9.story.includes("+1 berlian!"), false);
  assert.equal(r10.story.includes("+1 berlian!"), true);

  const hShop = createFase4Harness([{ userJid: USER_A, moneyBalance: 50_000_000n }]);
  const rpgShop = new RpgInfiniteService(hShop.profileRepo, hShop.txRepo, hShop.random, hShop.db);
  await rpgShop.shopBuy(GROUP_JID, USER_A, "berlian", MAX_DAILY_SHOP_BERLIAN_BUY, t0);
  await assert.rejects(() => rpgShop.shopBuy(GROUP_JID, USER_A, "berlian", 1, t0), /Batas beli \*Berlian\*/i);
  await rpgShop.shopBuy(GROUP_JID, USER_A, "batutempa", MAX_DAILY_SHOP_BATUTEMPA_BUY, t0);
  await assert.rejects(() => rpgShop.shopBuy(GROUP_JID, USER_A, "batutempa", 1, t0), /Batas beli \*Batu Tempa\*/i);

  const nextDay = new Date("2026-12-02T04:00:00Z");
  const nextBerlian = await rpgShop.shopBuy(GROUP_JID, USER_A, "berlian", 2, nextDay);
  assert.equal(nextBerlian.quantity, 2);
});

void test("Tahap 4.2 & 4.3: Skill Cap 150 progressive SP & curves, Divine Enchant + 6 efek baru + Pity ke-10", async () => {
  assert.equal(MAX_SKILL_STAT, 150);
  assert.equal(getSkillUpgradeSpCost(0, 75), 75);
  assert.equal(getSkillUpgradeSpCost(75, 75), 150);
  assert.equal(getSkillUpgradeSpCost(0, 150), 225);
  assert.equal(computeSkillStrPowerPct(150), 100);
  assert.equal(Math.round(computeSkillAgiCritRate(150) * 100), 28);
  assert.equal(computeSkillLukBonusPct(150), 65);
  assert.equal(computeSkillIntXpMult(150), 1.25);
  assert.equal(computeSkillChaBonusPct(150), 35);
  assert.ok(SKILL_SPECS.str.effect.includes("Lv.150"));

  let skState = createDefaultRpgState();
  skState = withSkills(skState, { str: 75, agi: 0, luk: 0, int: 0, cha: 0 });
  assert.equal(getSpentSkillPoints(skState), 75);
  const hSk = createFase4Harness([{ userJid: USER_A, level: 38, rpgState: serializeRpgState(skState) }]);
  // Lv.38 = 76 SP, spent 75, remaining 1 SP -> upgrading STR 75->76 requires 2 SP and must reject!
  const raidSvc = new RaidFarmBuffBountyService(hSk.profileRepo, hSk.txRepo, hSk.random, hSk.db);
  await assert.rejects(() => raidSvc.upgradeSkill(GROUP_JID, USER_A, "str", 1), /Dibutuhkan \*2 SP\*/i);

  assert.equal(TOOL_ENCHANT_MONEY_COST, 2_500_000n);
  assert.equal(DIVINE_ENCHANT_MIN_TOOL_LEVEL, 40);
  assert.equal(ENCHANT_DIVINE_PITY_THRESHOLD, 10);
  assert.equal(TOOL_ENCHANT_CATALOG.length, 16);
  for (const id of ["chrono_edge", "soul_breaker", "phoenix_ward", "aegis_sultan", "midas_touch", "alchemist_tide"] as const) {
    assert.ok(TOOL_ENCHANT_CATALOG.some((e) => e.id === id), `Enchant ${id} wajib ada`);
  }

  // Test Pity ke-10 100% Divine on Lv.40+ with Batu Tempa
  let encState = withToolState(createDefaultRpgState(), "sword", { level: 39, durability: 100 });
  encState = withItemsDelta(encState, { emas: 100, berlian: 50, batutempa: 20 });
  const hEnc = createFase4Harness(
    [{ userJid: USER_A, level: 80, moneyBalance: 500_000_000n, rpgState: serializeRpgState(encState) }],
    { intValue: (_min, max) => (max === 100 ? 1 : max), chanceValue: false },
  );
  const rpgEnc = new RpgInfiniteService(hEnc.profileRepo, hEnc.txRepo, hEnc.random, hEnc.db);

  // Below Lv.40 + Batu Tempa never rolls Divine or advances Lv.40+ Divine pity beyond 0
  const lowRoll = await rpgEnc.enchantTool(GROUP_JID, USER_A, "sword", true);
  assert.equal(lowRoll.tier, "rare");
  assert.equal(lowRoll.pityCountAfter, 0);

  // Raise sword to Lv.40 -> 9 rolls of non-Divine build pity 1..9 -> 10th guarantees Divine & resets to 0!
  const pEnc = hEnc.profiles.get(USER_A)!;
  pEnc.rpgState = serializeRpgState(
    withToolState(parseRpgState(pEnc.rpgState), "sword", { level: 40, durability: 100 }),
  ) as never;
  for (let i = 1; i <= 9; i += 1) {
    const r = await rpgEnc.enchantTool(GROUP_JID, USER_A, "sword", true);
    assert.notEqual(r.tier, "divine");
    assert.equal(r.pityTriggered, false);
    assert.equal(r.pityCountAfter, i);
  }
  const pity10 = await rpgEnc.enchantTool(GROUP_JID, USER_A, "sword", true);
  assert.equal(pity10.tier, "divine");
  assert.equal(pity10.pityTriggered, true);
  assert.equal(pity10.pityCountAfter, 0);
});

void test("Tahap 4.4a: Additive Combat Power, Monte Carlo Tier 10-11 Logistic Win-Rate, Hard Caps, & UGD PvE", async () => {
  const nowMs = 1_790_000_000_000;
  let t10Base = withToolState(createDefaultRpgState(), "sword", { level: 40, durability: 100 });
  t10Base = withToolState(t10Base, "armor", { level: 40, durability: 100 });
  t10Base = withAllSixPets(t10Base, 40, 4);
  t10Base = withSkills(t10Base, { str: 100, agi: 40, luk: 20, int: 10, cha: 10 });

  let t10JamuNaga = { ...t10Base, buffs: { ...t10Base.buffs, jamukuat: nowMs + 600_000 }, activePetId: "naga" as const };
  let t11Base = withToolState(withToolState(withAllSixPets(createDefaultRpgState(), 40, 4), "sword", { level: 45, durability: 100 }), "armor", { level: 45, durability: 100 });
  t11Base = withSkills(t11Base, { str: 150, agi: 60, luk: 30, int: 20, cha: 20 });
  let t11Buff = {
    ...withToolState(t11Base, "sword", { level: 45, durability: 100, enchant: { id: "boss_slayer", tier: "divine" } }),
    buffs: { ...t11Base.buffs, jamukuat: nowMs + 600_000 },
  };
  let max50 = withToolState(withToolState(withAllSixPets(createDefaultRpgState(), 50, 5), "sword", { level: 50, durability: 100, enchant: { id: "boss_slayer", tier: "divine" } }), "armor", { level: 50, durability: 100, enchant: { id: "fortress", tier: "divine" } });
  max50 = { ...withSkills(max50, { str: 150, agi: 150, luk: 150, int: 150, cha: 150 }), buffs: { ...max50.buffs, jamukuat: nowMs + 600_000 }, activePetId: "naga" };

  assert.ok(calculatePlayerCombatPower(377, max50, undefined, nowMs) < 12_000, "Additive power must prevent multiplicative 23k blowup");

  const prng = makeMulberry32(42);
  const runTrials = (st: typeof t10Base, lv: number, bossId: "chrono_warden" | "celestial_sovereign") => {
    let wins = 0;
    const spec = SOLO_ENDGAME_BOSS_SPECS[bossId];
    for (let i = 0; i < 4_000; i += 1) {
      const round = resolveSoloBossRound(st, lv, bossId, spec, null, spec.bossName, nowMs, prng);
      if (round.won) wins += 1;
    }
    return wins / 4_000;
  };
  const pT10Plain = runTrials(t10Base, 180, "chrono_warden");
  const pT10Buff = runTrials(t10JamuNaga, 180, "chrono_warden");
  const pT11Plain = runTrials(t11Base, 250, "celestial_sovereign");
  const pT11Buff = runTrials(t11Buff, 250, "celestial_sovereign");
  const pT11Max = runTrials(max50, 377, "celestial_sovereign");

  assert.ok(pT10Plain >= 0.42 && pT10Plain <= 0.65, `T10 plain rate=${String(pT10Plain)}`);
  assert.ok(pT10Buff >= 0.80, `T10+Jamu+Naga rate=${String(pT10Buff)}`);
  assert.ok(pT11Plain >= 0.20 && pT11Plain <= 0.42, `T11 plain rate=${String(pT11Plain)}`);
  assert.ok(pT11Buff >= 0.82, `T11+Jamu+Divine rate=${String(pT11Buff)}`);
  assert.ok(pT11Max >= 0.99, `Max50 rate=${String(pT11Max)}`);

  // Regresi bug Fight Warden (Power 5367 > max 5100 harus selalu menang, kalah hanya jika playerPower < powerMax dan tampil bossPower > playerPower)
  const wardenSpec = SOLO_ENDGAME_BOSS_SPECS.chrono_warden;
  const strongOverMax = {
    ...withToolState(withToolState(withAllSixPets(createDefaultRpgState(), 40, 4), "sword", { level: 45, durability: 100 }), "armor", { level: 45, durability: 100 }),
    skills: { str: 140, agi: 40, luk: 20, int: 10, cha: 10 },
    buffs: { ...t10Base.buffs, jamukuat: nowMs + 600_000 },
    activePetId: "naga" as const,
  };
  assert.ok(calculatePlayerCombatPower(160, strongOverMax, undefined, nowMs) >= wardenSpec.powerMax);
  const alwaysFailChancePrng = { intBetween: (min: number) => min, chance: () => false };
  const overMaxOutcome = resolveSoloBossRound(strongOverMax, 160, "chrono_warden", wardenSpec, null, wardenSpec.bossName, nowMs, alwaysFailChancePrng);
  assert.equal(overMaxOutcome.won, true);
  assert.ok(overMaxOutcome.playerPower > overMaxOutcome.bossPower);

  const forcedLoseSubMax = resolveSoloBossRound(t10Base, 140, "chrono_warden", wardenSpec, null, wardenSpec.bossName, nowMs, alwaysFailChancePrng);
  assert.equal(forcedLoseSubMax.won, false);
  assert.ok(
    forcedLoseSubMax.bossPower > forcedLoseSubMax.playerPower && forcedLoseSubMax.bossPower <= wardenSpec.powerMax,
    `Losing Warden display power (${String(forcedLoseSubMax.bossPower)}) must exceed playerPower (${String(forcedLoseSubMax.playerPower)})`,
  );

  // Hard Caps verification: Armor <=54%/58%, Total DR <=68%, UGD save <=35%, Vampiric [5,9,13,18]
  assert.equal(computeArmorDamageReductionRate(withToolState(createDefaultRpgState(), "armor", { level: 50, durability: 100 })), 0.54);
  assert.equal(computeArmorDamageReductionRate(max50), 0.58);
  assert.ok(computeBossHpDamage(100, max50, 1, 0.55) >= 32, "Combined DR strictly capped <= 68%");
  assert.ok(Math.max(...PET_GRIFFIN_UGD_SAVE_CHANCE) <= 0.35);
  assert.ok(Math.max(...PET_PHONIX_REBIRTH_FLARE_CHANCE) <= 0.35);
  assert.deepEqual(ENCHANT_VAMPIRIC_HEAL, { rare: 5, epic: 9, mythic: 13, divine: 18 });

  // World Boss & Tier 10/11 entry gates
  for (const wb of WORLD_BOSS_CATALOG) {
    assert.ok(wb.rewardPool >= 4_000_000n && wb.rewardPool <= 15_000_000n);
  }
  const hGate = createFase4Harness([{ userJid: USER_A, level: 250, moneyBalance: 50_000_000n, rpgState: serializeRpgState(t11Base) }]);
  const rpgGate = new RpgInfiniteService(hGate.profileRepo, hGate.txRepo, hGate.random, hGate.db);
  await assert.rejects(() => rpgGate.fightBoss(GROUP_JID, USER_A, "celestial_sovereign", new Date(nowMs)), /Divine/i);

  // UGD 10m in PvE (Adventure when HP -> 0 on Lv >= 15)
  let lowHpState = withToolState(createDefaultRpgState(), "armor", { level: 0, durability: 0 });
  lowHpState.hp = 25;
  const hUgd = createFase4Harness(
    [{ userJid: USER_A, level: 20, rpgState: serializeRpgState(lowHpState) }],
    { intValue: (_min, max) => max, chanceValue: false },
  );
  const rpgUgd = new RpgInfiniteService(hUgd.profileRepo, hUgd.txRepo, hUgd.random, hUgd.db);
  const advRes = await rpgUgd.runAdventure(GROUP_JID, USER_A, new Date(nowMs));
  assert.equal(advRes.hpAfter, 0);
  const profUgd = await hUgd.profileRepo.findByGroupAndUser(GROUP_JID, USER_A);
  assert.equal(parseRpgState(profUgd?.rpgState).ugdUntil, nowMs + 10 * 60 * 1000);
});

void test("Tahap 4.4b: Pet 301k/77.7M/36 Berlian, Hunger < 20% 50% weaken, .pilihpet, .makan, .fightwarden/.fightsovereign, & .rebirth V3", async () => {
  assert.equal(SHOP_ITEM_MAP.get("ramuanpet")?.buyPrice, 45_000n);
  let expTotal = 0;
  for (let lv = 1; lv < 40; lv += 1) expTotal += getPetExpToNextLevel(lv);
  assert.equal(expTotal, 301_000);

  let evoMoneyTotal = 0n;
  let evoBerlianTotal = 0;
  for (const pet of PET_TYPES) {
    for (let s = 1; s <= 4; s += 1) {
      evoMoneyTotal += PET_EVOLUTION_PATHS[pet][s]!.costMoney;
      evoBerlianTotal += PET_EVOLUTION_PATHS[pet][s]!.materials.berlian ?? 0;
    }
  }
  assert.equal(evoMoneyTotal, 77_700_000n);
  assert.equal(evoBerlianTotal, 36);

  // Hunger < 20% weakens pet combat bonus by 50% & duplicate pet drop at Lv.40 gives EXP instead of +1 lv
  let petState = withAllSixPets(createDefaultRpgState(), 40, 4, 100);
  petState = withItemsDelta(petState, { steak: 2 });
  petState.crates.legendary = 1;
  petState.hp = 40;
  const fullHungerPower = calculatePlayerCombatPower(100, { ...petState, activePetId: "centaur" }, undefined, 1000);
  const hungryState = withPetState({ ...petState, activePetId: "centaur" }, "centaur", { level: 40, exp: 0, hunger: 10, stage: 4 });
  const hungryPower = calculatePlayerCombatPower(100, hungryState, undefined, 1000);
  assert.ok(hungryPower < fullHungerPower, "hunger < 20% must weaken Centaur pet perk");

  const h = createFase4Harness(
    [{ userJid: USER_A, level: 250, moneyBalance: 500_000_000n, rpgState: serializeRpgState(petState) }],
    { intValue: (_min, max) => max, chanceValue: true },
  );
  const rpg = new RpgInfiniteService(h.profileRepo, h.txRepo, h.random, h.db);

  // .pilihpet naga overrides Phonix rarity priority
  const chosen = await rpg.chooseActivePet(GROUP_JID, USER_A, "naga");
  assert.equal(chosen.petId, "naga");
  assert.equal(getFeaturedPet(parseRpgState((await h.profileRepo.findByGroupAndUser(GROUP_JID, USER_A))?.rpgState))?.id, "naga");

  // .open legendary crate at Lv.40 adds EXP (remains Lv.40, NOT instant jump Lv.41)
  const opened = await rpg.openCrate(GROUP_JID, USER_A, "legendary", 1);
  assert.equal(opened.petsGained[0]?.newLevel, 40);

  // .makan steak heals HP and sets activeFoodBuff (+8% ATK boosts combat power)
  const powerBeforeFood = await rpg.getSoloBossOverview(GROUP_JID, USER_A, new Date(1000));
  const ate = await rpg.eatFood(GROUP_JID, USER_A, "steak", new Date(1000));
  assert.equal(ate.hpAfter, 95);
  assert.equal(ate.atkPct, 8);
  const powerWithFood = await rpg.getSoloBossOverview(GROUP_JID, USER_A, new Date(2000));
  assert.ok(powerWithFood.playerPower > powerBeforeFood.playerPower);

  // Commands registered
  for (const cmd of ["pilihpet", "makan", "fightwarden", "fightsovereign"]) {
    assert.equal(commandRouter.has(cmd), true, `Command .${cmd} must be registered`);
  }
  await commandRouter.handle(buildCommandContext({ commandName: "makan", args: [] }));

  // .rebirth V3.5 constants
  assert.equal(PRESTIGE_BASE_COST, 15_000_000n);
  assert.equal(PRESTIGE_MAX_LEVEL, 3);
  assert.equal(getPrestigeCost(0), 15_000_000n);
  assert.equal(getPrestigeCost(2), 45_000_000n);
  assert.equal(applyPrestigeMoneyBoost(1_000_000n, 3), 1_000_000n);
  assert.equal(applyPrestigeXpBoost(1_000, 3), 1_060);
});
