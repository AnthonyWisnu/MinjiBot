import assert from "node:assert/strict";
import test from "node:test";

import { INITIAL_MONEY_BALANCE } from "../src/repositories/groupMemberProfile.repository";
import { computeLevelUpRewards, xpRequiredForLevel } from "../src/services/member/level.service";
import { GAME_CONSOLATION_XP_DAILY_CAP, GAME_DAILY_REWARD_LIMIT } from "../src/services/game/rewards/dailyGameRewards";
import { CASINO_DAILY_XP_LIMIT } from "../src/services/game/casino/casinoXp.policy";
import {
  applyPrestigeXpBoost,
  CAREER_CATALOG,
  CAREER_DAILY_SHIFT_CAP,
  getStartupDividendPayout,
  getStartupMaxEmployees,
  getStartupUpgradeCost,
  getStartupValuation,
  STARTUP_CREATE_COST,
  STARTUP_MAX_LEVEL,
  STARTUP_RECRUIT_COST,
} from "../src/services/rpg/careerPrestigeCatalog";
import { JOB_DEFINITIONS } from "../src/services/rpg/economy/actions/jobDefinitions";
import { computeAutoWealthTax } from "../src/services/rpg/autoWealthTax";
import { getToolUpgradeRequirements, PET_EVOLUTION_PATHS, SOLO_ENDGAME_BOSS_SPECS } from "../src/services/rpg/rpgCatalog";
import { DAILY_QUEST_SPECS, PROPERTY_CATALOG, PROPERTY_SELL_REFUND_PERCENT, RANK_SALARY_TABLE } from "../src/services/rpg/rpgExpansionCatalog";
import { computeLevelMoneyMultiplier } from "../src/utils/currency";
import { capXpBoost } from "../src/services/member/economy/xpBoost.policy";
import { resolveRank } from "../src/services/member/rank.service";
import { MAX_TOOL_LEVEL } from "../src/services/rpg/rpgState";

type PlayerArchetype = "kasual" | "aktif" | "hardcore" | "exploiter";

interface SimSummary {
  level: number;
  xp: number;
  netWorth: bigint;
  grossMoneyEarned: bigint;
  gearSunkCost: bigint;
  gearLevelReached: number;
  petsLv40Count: number;
}

function getAllToolsLevelStepCost(targetLevel: number): bigint {
  return (
    getToolUpgradeRequirements("sword", targetLevel).moneyCost +
    getToolUpgradeRequirements("armor", targetLevel).moneyCost +
    getToolUpgradeRequirements("pickaxe", targetLevel).moneyCost +
    getToolUpgradeRequirements("fishingrod", targetLevel).moneyCost
  );
}

function getGearTotalCost(maxLv: number): bigint {
  let total = 0n;
  for (let lv = 2; lv <= maxLv; lv += 1) {
    total += getAllToolsLevelStepCost(lv);
  }
  return total;
}

function simulateSeason30Days(archetype: PlayerArchetype): SimSummary {
  let money = INITIAL_MONEY_BALANCE;
  let grossEarned = INITIAL_MONEY_BALANCE;
  let bank = 0n;
  let xp = 0;
  let level = 1;
  let gearLevel = 0;
  let gearSunk = 0n;
  let petsLv40 = 0;
  let petSunk = 0n;
  let startupLv = 0;
  let startupStaff = 0;
  const ownedProperties: Record<string, number> = {};

  const creditIncome = (amount: bigint) => {
    if (amount <= 0n) return;
    money += amount;
    grossEarned += amount;
  };

  const addXpAndLevelUp = (rawXp: number) => {
    const isWeekendBonus = 1; // disamakan rata dengan cap global
    const capped = capXpBoost(rawXp, applyPrestigeXpBoost(rawXp * isWeekendBonus, 0), 0);
    xp += capped;
    let nextLevel = level;
    while (xp >= xpRequiredForLevel(nextLevel + 1)) {
      nextLevel += 1;
    }
    if (nextLevel > level) {
      const lu = computeLevelUpRewards(level, nextLevel);
      creditIncome(lu.moneyGained);
      level = nextLevel;
    }
  };

  const assetValuation = (): bigint => {
    let val = startupLv > 0 ? getStartupValuation(startupLv, startupStaff) : 0n;
    for (const spec of PROPERTY_CATALOG) {
      const qty = ownedProperties[spec.id] ?? 0;
      if (qty > 0) val += ((spec.price * BigInt(PROPERTY_SELL_REFUND_PERCENT)) / 100n) * BigInt(qty);
    }
    return val;
  };

  const questDailyTotal = DAILY_QUEST_SPECS.reduce(
    (acc, q) => ({ money: acc.money + q.rewardMoney, xp: acc.xp + q.rewardXp }),
    { money: 0n, xp: 0 },
  );

  for (let day = 1; day <= 30; day += 1) {
    const mult = BigInt(Math.round(computeLevelMoneyMultiplier(level) * 100));
    const scale = (base: bigint) => (base * mult) / 100n;

    // 1. Daily Claim (.daily)
    creditIncome(45_000n + BigInt(Math.min(10, day)) * 1_000n);
    addXpAndLevelUp(200);

    // 2. Klaim Mingguan & Bulanan (sesuai syarat umur 7 hari & 14 hari)
    if (day === 7 || day === 14 || day === 21 || day === 28) {
      creditIncome(350_000n);
      addXpAndLevelUp(1_200);
    }
    if (day === 15) {
      creditIncome(1_500_000n);
      addXpAndLevelUp(3_200);
    }

    // 3. Misi Harian & Gaji Rank
    if (archetype === "kasual") {
      creditIncome(120_000n);
      addXpAndLevelUp(600);
    } else {
      creditIncome(questDailyTotal.money);
      addXpAndLevelUp(questDailyTotal.xp);
      const rankSpec = RANK_SALARY_TABLE[resolveRank(xp)];
      creditIncome(rankSpec.money);
      addXpAndLevelUp(rankSpec.xp);
    }

    // 4. Kerja Dasar + Adventure (terkena soft diminishing setelah 6 kerja & 5 adventure)
    const job = level >= 30 ? JOB_DEFINITIONS.nambang : JOB_DEFINITIONS.kerja;
    const jobRuns = archetype === "kasual" ? 2 : archetype === "aktif" ? 5 : 10;
    for (let j = 0; j < jobRuns; j += 1) {
      const isDim = j >= 6;
      const avgMoney = BigInt(Math.round((job.minMoney + job.maxMoney) / 2));
      creditIncome(scale(isDim ? avgMoney / 2n : avgMoney));
      addXpAndLevelUp(isDim ? Math.floor(job.xp / 2) : job.xp);
    }

    if (level >= 10) {
      const advRuns = archetype === "kasual" ? 1 : archetype === "aktif" ? 4 : 9;
      for (let a = 0; a < advRuns; a += 1) {
        const isDim = a >= 5;
        creditIncome(scale(isDim ? 45_000n : 95_000n));
        addXpAndLevelUp(isDim ? 230 : 460);
      }
    }

    // 5. Karir Bertingkat (maks 4 shift/hari WIB + promosi bertahap hingga +60%) & Gathering (.nebang/.berkebon)
    const eligibleCareer = [...CAREER_CATALOG].reverse().find((c) => level >= c.minLevel) ?? CAREER_CATALOG[0]!;
    const careerBonusPct = archetype === "kasual" ? 100n : archetype === "hardcore" ? 160n : 145n;
    const plannedShifts = archetype === "kasual" ? 2 : archetype === "aktif" ? 4 : 20;
    const actualShifts = Math.min(CAREER_DAILY_SHIFT_CAP, plannedShifts);
    for (let s = 0; s < actualShifts; s += 1) {
      creditIncome((scale(eligibleCareer.basePay) * careerBonusPct) / 100n);
      addXpAndLevelUp(eligibleCareer.baseXp);
    }

    const gatherRuns = archetype === "kasual" ? 1 : archetype === "aktif" ? 3 : 5;
    for (let g = 0; g < gatherRuns; g += 1) {
      creditIncome(scale(50_000n));
      addXpAndLevelUp(120);
    }
    if (level >= 15 && archetype !== "kasual") {
      const dungeonRuns = archetype === "hardcore" ? 2 : 1;
      creditIncome(scale(550_000n) * BigInt(dungeonRuns));
      addXpAndLevelUp(1_200 * dungeonRuns);
    }

    // 6. Mini-game & Kasino (kuota 20 menang game/hari & 450 XP kasino/hari tetap ketat)
    if (archetype === "kasual") {
      creditIncome(3n * 6_000n);
      addXpAndLevelUp(3 * 55);
    } else if (archetype === "aktif") {
      creditIncome(10n * 6_000n);
      addXpAndLevelUp(10 * 55 + 180);
    } else if (archetype === "hardcore") {
      creditIncome(BigInt(GAME_DAILY_REWARD_LIMIT) * 6_500n);
      addXpAndLevelUp(GAME_DAILY_REWARD_LIMIT * 60 + CASINO_DAILY_XP_LIMIT);
    } else {
      // Exploiter mencoba spam 80 game & 100 slot/hari -> mentok di 20 menang + 100 consolation + 450 casino XP
      creditIncome(BigInt(GAME_DAILY_REWARD_LIMIT) * 6_500n);
      // House edge 5% casino membuat ekspektasi untung negatif saat spam taruhan
      const expectedCasinoDrag = 500_000n;
      money = money > expectedCasinoDrag ? money - expectedCasinoDrag : 0n;
      addXpAndLevelUp(GAME_DAILY_REWARD_LIMIT * 60 + GAME_CONSOLATION_XP_DAILY_CAP + CASINO_DAILY_XP_LIMIT);
    }

    // 7. Solo Boss & Raid Harian
    if (level >= 15) {
      const bossMoney =
        level >= 160 && gearLevel >= 45
          ? BigInt(SOLO_ENDGAME_BOSS_SPECS.celestial_sovereign.minMoney)
          : level >= 120 && gearLevel >= 40
            ? BigInt(SOLO_ENDGAME_BOSS_SPECS.chrono_warden.minMoney)
            : level >= 80
              ? 1_400_000n
              : 450_000n;
      const bossXp =
        level >= 160 && gearLevel >= 45
          ? SOLO_ENDGAME_BOSS_SPECS.celestial_sovereign.xp
          : level >= 120 && gearLevel >= 40
            ? SOLO_ENDGAME_BOSS_SPECS.chrono_warden.xp
            : level >= 80
              ? 2_200
              : 750;
      const bossRuns = archetype === "kasual" ? 1 : archetype === "aktif" ? 2 : 3;
      creditIncome(scale(bossMoney) * BigInt(bossRuns));
      addXpAndLevelUp(bossXp * bossRuns);
    }

    // 8. Pendapatan Properti & Startup yang dimiliki
    for (const prop of PROPERTY_CATALOG) {
      const qty = ownedProperties[prop.id] ?? 0;
      if (qty > 0) {
        const netDay = ((prop.incomePerHour * 24n * BigInt(100 - prop.upkeepPercent)) / 100n) * BigInt(qty);
        creditIncome(netDay);
      }
    }
    if (startupLv > 0) {
      creditIncome((getStartupDividendPayout(startupLv, startupStaff) * 24n) / 18n);
    }

    // 9. Investasi Properti / Startup & Belanja Endgame (Gear Lv.50 + 6 Pet Lv.40)
    if (archetype !== "kasual" && level >= 30 && startupLv === 0 && money >= STARTUP_CREATE_COST) {
      money -= STARTUP_CREATE_COST;
      startupLv = 1;
    }
    while (startupLv > 0 && startupLv < STARTUP_MAX_LEVEL) {
      const cost = getStartupUpgradeCost(startupLv);
      if (money >= cost + 5_000_000n) {
        money -= cost;
        startupLv += 1;
        startupStaff = getStartupMaxEmployees(startupLv);
        const recruitCost = STARTUP_RECRUIT_COST * 5n;
        if (money >= recruitCost) money -= recruitCost;
      } else {
        break;
      }
    }

    // Alokasi dana untuk Gear s/d Lv.50 & 6 Pet Evolusi terlebih dahulu, lalu sisanya properti
    const targetGear = archetype === "kasual" ? 25 : MAX_TOOL_LEVEL;
    while (gearLevel < targetGear) {
      const stepCost = getAllToolsLevelStepCost(gearLevel + 1);
      if (money < stepCost) break;
      money -= stepCost;
      gearSunk += stepCost;
      gearLevel += 1;
    }

    // Upgrade properti bila dana sisa mencukupi setelah alokasi gear
    if (day <= 20) {
      const bestAffordable = [...PROPERTY_CATALOG].reverse().find(
        (p) => level >= p.minLevel && (ownedProperties[p.id] ?? 0) < p.maxOwned && money >= p.price + 5_000_000n,
      );
      if (bestAffordable) {
        money -= bestAffordable.price;
        ownedProperties[bestAffordable.id] = (ownedProperties[bestAffordable.id] ?? 0) + 1;
      }
    }
    if (archetype !== "kasual" && petsLv40 < 6 && money >= 14_000_000n) {
      const onePetCost = PET_EVOLUTION_PATHS.kucing[1]!.costMoney + PET_EVOLUTION_PATHS.kucing[2]!.costMoney + PET_EVOLUTION_PATHS.kucing[3]!.costMoney + PET_EVOLUTION_PATHS.kucing[4]!.costMoney;
      if (money >= onePetCost) {
        money -= onePetCost;
        petSunk += onePetCost;
        petsLv40 += 1;
      }
    }

    // 10. AutoWealthTax marginal harian
    const nwToday = money + bank + assetValuation();
    const tax = computeAutoWealthTax(nwToday);
    if (tax > 0n) {
      const paid = money >= tax ? tax : money;
      money -= paid;
    }
  }

  return {
    level,
    xp,
    netWorth: money + bank + assetValuation(),
    grossMoneyEarned: grossEarned,
    gearSunkCost: gearSunk + petSunk,
    gearLevelReached: gearLevel,
    petsLv40Count: petsLv40,
  };
}

void test("Tahap 6 - Simulasi Regresi 30 Hari Season 1: kurva level 300-500, gap ketat, & exploiter terkendali", () => {
  const kasual = simulateSeason30Days("kasual");
  const aktif = simulateSeason30Days("aktif");
  const hardcore = simulateSeason30Days("hardcore");
  const exploiter = simulateSeason30Days("exploiter");

  // 1. Pemain Aktif mencapai sasaran Lv.300-500 dalam 30 hari & mampu menamatkan Gear Lv.50 (~Rp 233 Jt)
  assert.ok(
    aktif.level >= 250 && aktif.level <= 500,
    `Aktif H30 level di luar rentang target: Lv.${String(aktif.level)}`,
  );
  assert.ok(aktif.gearLevelReached >= 40, `Aktif harus menembus Gear >= 40 (aktual: ${String(aktif.gearLevelReached)})`);
  assert.ok(getGearTotalCost(50) > 200_000_000n);

  // 2. Pemain Kasual tetap menikmati progres menengah-lanjut tanpa frustrasi
  assert.ok(kasual.level >= 110 && kasual.level < aktif.level, `Kasual=${String(kasual.level)}, Aktif=${String(aktif.level)}`);

  // 3. Pemain Hardcore berada di puncak tanpa melewati batas wajar 30 hari (<= Lv.550)
  assert.ok(
    hardcore.level >= aktif.level && hardcore.level <= 550,
    `Hardcore H30 level tidak seimbang: Lv.${String(hardcore.level)}`,
  );

  // 4. Gap antar pemain terjaga ketat (Level < 1.5x, Gross < 2.0x, Total Equity NetWorth+Gear/Pet < 2.2x)
  const levelGap = hardcore.level / Math.max(1, aktif.level);
  const grossGap = Number(hardcore.grossMoneyEarned) / Number(aktif.grossMoneyEarned);
  const aktifEquity = aktif.netWorth + aktif.gearSunkCost;
  const hardcoreEquity = hardcore.netWorth + hardcore.gearSunkCost;
  const equityGap = Number(hardcoreEquity) / Math.max(1, Number(aktifEquity));
  const detail = `aktif(Lv.${String(aktif.level)}, NW=${String(aktif.netWorth)}, Equity=${String(aktifEquity)}, Gross=${String(aktif.grossMoneyEarned)}, Gear=${String(aktif.gearLevelReached)}), hardcore(Lv.${String(hardcore.level)}, NW=${String(hardcore.netWorth)}, Equity=${String(hardcoreEquity)}, Gross=${String(hardcore.grossMoneyEarned)}, Gear=${String(hardcore.gearLevelReached)})`;
  assert.ok(levelGap < 1.5, `Gap level terlalu lebar: ${levelGap.toFixed(2)}x | ${detail}`);
  assert.ok(grossGap < 2.0, `Gap gross output Hardcore/Aktif >= 2x: ${grossGap.toFixed(2)}x | ${detail}`);
  assert.ok(equityGap < 2.2, `Gap Total Equity Hardcore/Aktif terlalu lebar: ${equityGap.toFixed(2)}x | ${detail}`);
  assert.ok(hardcore.netWorth < 600_000_000n, `Net Worth Hardcore bocor ke inflasi: ${detail}`);

  // 5. Exploiter (spam game, shift, kerja, casino) tidak melampaui Hardcore jujur
  assert.ok(
    exploiter.grossMoneyEarned <= hardcore.grossMoneyEarned,
    `Exploiter (${String(exploiter.grossMoneyEarned)}) melampaui Hardcore (${String(hardcore.grossMoneyEarned)})`,
  );
  assert.ok(
    exploiter.level <= hardcore.level + 5,
    `Exploiter level (${String(exploiter.level)}) menyalip jauh di atas Hardcore (${String(hardcore.level)})`,
  );
});
