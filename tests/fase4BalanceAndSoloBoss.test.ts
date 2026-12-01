import assert from "node:assert/strict";
import test from "node:test";
import { DailyClaimService } from "../src/services/member/dailyClaim.service";
import { AUTO_WEALTH_TAX_DAILY_CAP, AUTO_WEALTH_TAX_THRESHOLD, computeAutoWealthTax, resolveAutoWealthTaxBps } from "../src/services/rpg/autoWealthTax";
import { getNextPetEvolutionSpec, getPetExpToNextLevel, getRamuanExpPerBottle, getToolUpgradeRequirements, KAPSUL_PET_EXP, SHOP_ITEM_MAP, TOOL_ENCHANT_MATERIALS, TOOL_ENCHANT_MONEY_COST } from "../src/services/rpg/rpgCatalog";
import { RpgEconomyService } from "../src/services/rpg/rpgEconomy.service";
import { calculatePlayerCombatPower, calculateToolRepairQuote, RpgInfiniteService } from "../src/services/rpg/rpgInfinite.service";
import { createDefaultRpgState, MAX_PET_LEVEL, MAX_TOOL_LEVEL, resolveSetResonance, serializeRpgState, withItemsDelta, withPetExpedition, withPetState, withToolsDurabilityDelta, withToolState } from "../src/services/rpg/rpgState";
import { GROUP_JID, USER_A, createFase4Harness } from "./helpers/balanceBoss.fixture";

void test("Fase 4 Part J: Auto-Wealth Tax V3 (0,35%-1,35% + maksimal Rp 30 juta per hari) & UI labels", async () => {
  assert.equal(AUTO_WEALTH_TAX_DAILY_CAP, 30_000_000n);
  assert.equal(resolveAutoWealthTaxBps(AUTO_WEALTH_TAX_THRESHOLD), 0n);
  assert.equal(resolveAutoWealthTaxBps(400_000_000n), 35n);
  assert.equal(resolveAutoWealthTaxBps(650_000_000n), 75n);
  assert.equal(resolveAutoWealthTaxBps(650_000_001n), 135n);

  // Rp 600 juta: 200 Jt * 0,35% (700rb) + 200 Jt * 0,75% (1,5 Jt) = Rp 2,2 Juta. Pajak Rp 500 miliar dibatasi Rp 30 Juta.
  assert.equal(computeAutoWealthTax(600_000_000n), 2_200_000n);
  assert.equal(computeAutoWealthTax(500_000_000_000n), 30_000_000n);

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
  assert.equal(res.autoWealthTaxPaid, 30_000_000n);
});

void test("Fase 4 Part K: Biaya Gear Lv.1-50, Enchant Rp 2,5Jt, Ramuan Rp 45rb & Evo Pet S1-4", () => {
  let swordTotalMoney = 0n;
  let swordBerlian = 0;
  let swordBatu = 0;
  for (let lv = 2; lv <= MAX_TOOL_LEVEL; lv += 1) {
    const req = getToolUpgradeRequirements("sword", lv);
    swordTotalMoney += req.moneyCost;
    swordBerlian += req.materials.berlian ?? 0;
    swordBatu += req.materials.batutempa ?? 0;
  }
  assert.equal(swordTotalMoney, 233_289_000n);
  assert.equal(swordBerlian, 60);
  assert.equal(swordBatu, 20);

  assert.equal(TOOL_ENCHANT_MONEY_COST, 2_500_000n);
  assert.deepEqual(TOOL_ENCHANT_MATERIALS, { emas: 4, berlian: 1 });
  assert.equal(SHOP_ITEM_MAP.get("ramuanpet")?.buyPrice, 45_000n);
  assert.equal(KAPSUL_PET_EXP, 3_000);

  let bottles = 9;
  for (let lv = 10; lv < MAX_PET_LEVEL; lv += 1) {
    const perBottle = getRamuanExpPerBottle(lv) ?? 1;
    bottles += Math.ceil(getPetExpToNextLevel(lv) / perBottle);
  }
  assert.equal(bottles, 320);

  let phonixS1To4 = 0n;
  let kucingS1To4 = 0n;
  for (let stage = 0; stage < 4; stage += 1) {
    const np = getNextPetEvolutionSpec("phonix", stage);
    const nk = getNextPetEvolutionSpec("kucing", stage);
    if (np) phonixS1To4 += np.costMoney;
    if (nk) kucingS1To4 += nk.costMoney;
  }
  assert.equal(kucingS1To4, 3_700_000n);
  assert.equal(phonixS1To4, 22_200_000n);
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

  // Durability Mastery + Mythic Sturdy 55% discount (-5 wear from -10)
  const afterWear = withToolsDurabilityDelta(base, { armor: -10 });
  assert.equal(afterWear.tools.armor.durability, 55);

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
  assert.ok(nambangRes.moneyGained > 400_000n);
  assert.match(nambangRes.story, /Vein Seeker/i);
});
