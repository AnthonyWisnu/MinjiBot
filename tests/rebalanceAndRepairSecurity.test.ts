import { test } from "node:test";
import assert from "node:assert/strict";
import { commandRouter } from "../src/commands";
import { DailyClaimService } from "../src/services/member/dailyClaim.service";
import {
  getDailyTransferOutCap,
  getWeeklyTransferInCap,
  WalletBankService,
} from "../src/services/member/walletBank.service";
import { AUTO_WEALTH_TAX_THRESHOLD, computeAutoWealthTax } from "../src/services/rpg/autoWealthTax";
import { RaidFarmBuffBountyService, WORLD_BOSS_ATTACK_COOLDOWN_MS, WORLD_BOSS_MAX_CRIT_DAMAGE_PER_HIT, WORLD_BOSS_MAX_DAMAGE_PER_HIT } from "../src/services/rpg/raidFarmBuffBounty.service";
import { RpgEconomyService } from "../src/services/rpg/rpgEconomy.service";
import { RpgExpansionService } from "../src/services/rpg/rpgExpansion.service";
import { PROPERTY_MAP } from "../src/services/rpg/rpgExpansionCatalog";
import { calculatePlayerCombatPower, RpgInfiniteService } from "../src/services/rpg/rpgInfinite.service";
import { createDefaultRpgState, parseRpgState, serializeRpgState, withItemsDelta, withPetState, withToolState } from "../src/services/rpg/rpgState";
import { InvalidAmountError } from "../src/types/memberEconomy";
import { GROUP_JID, USER_A, USER_B, createFullHarness } from "./helpers/repairSecurity.fixture";

void test("Durability & .repair: 0% durability disables combat/gathering bonuses and .repair restores them", async () => {
  assert.equal(commandRouter.has("repair"), true);
  assert.equal(commandRouter.has("perbaikialat"), true);

  let state = createDefaultRpgState();
  state = withToolState(state, "sword", { level: 5, durability: 60 });
  state = withToolState(state, "armor", { level: 3, durability: 0 });
  state = withToolState(state, "pickaxe", { level: 4, durability: 0 });
  state = withItemsDelta(state, { besi: 20, batu: 20, kayu: 20 });

  // 0% durability disables armor & sword bonuses cleanly
  const brokenState = withToolState(state, "sword", { level: 5, durability: 0 });
  const baseOnlyPower = calculatePlayerCombatPower(10, createDefaultRpgState());
  const brokenPower = calculatePlayerCombatPower(10, brokenState);
  assert.equal(brokenPower, baseOnlyPower);

  const activeSwordPower = calculatePlayerCombatPower(10, state);
  assert.ok(activeSwordPower > brokenPower);

  const h = createFullHarness([
    {
      userJid: USER_A,
      level: 10,
      moneyBalance: 50_000_000n,
      rpgState: serializeRpgState(state),
    },
  ]);

  const rpg = new RpgInfiniteService(
    h.profileRepo as never,
    h.txRepo as never,
    { intBetween: (min) => min, chance: () => false },
    h.db as never,
  );

  // Pickaxe at 0% durability grants zero tool bonus (25rb * 1.04 Lv.10 = 26.000n, without +60% bonus!)
  const gatherRes = await rpg.runGathering(GROUP_JID, USER_A, "nebang", new Date("2026-11-28T06:00:00Z"));
  assert.equal(gatherRes.moneyGained, 26_000n);

  // Single tool repair (.repair sword) repairs only sword
  const repSword = await rpg.repairTools(GROUP_JID, USER_A, "sword");
  assert.equal(repSword.repaired.length, 1);
  assert.equal(repSword.repaired[0]?.toolId, "sword");
  assert.equal(repSword.repaired[0]?.durabilityBefore, 60);
  assert.equal(repSword.repaired[0]?.durabilityAfter, 100);
  assert.ok(repSword.totalMoneyCost > 0n);

  // Repair all remaining damaged tools (.repair all)
  const repAll = await rpg.repairTools(GROUP_JID, USER_A, "all");
  assert.equal(repAll.repaired.length, 2); // armor + pickaxe

  // Subsequent .repair all rejects because all tools are 100%
  await assert.rejects(() => rpg.repairTools(GROUP_JID, USER_A, "all"), /prima/i);
});

void test("Boss evolution challenge, auto-win gear check, separate boss CD, and World Boss hit caps", async () => {
  const t0 = 1_785_000_000_000;
  let maxedState = createDefaultRpgState();
  maxedState = withToolState(maxedState, "sword", { level: 10, durability: 100 });
  maxedState = withToolState(maxedState, "armor", { level: 10, durability: 100 });
  maxedState = withPetState(maxedState, "phonix", { level: 30, exp: 0, hunger: 100, stage: 3 });
  maxedState.skills.str = 50;
  maxedState.buffs.jamukuat = t0 + 3_600_000;

  const h = createFullHarness([
    {
      userJid: USER_A,
      level: 99,
      moneyBalance: 100_000_000n,
      rpgState: serializeRpgState(maxedState),
    },
  ]);

  const rpg = new RpgInfiniteService(
    h.profileRepo as never,
    h.txRepo as never,
    {
      intBetween: (_min, max) => max,
      chance: () => true, // memicu Evolved Phase pada boss puncak
    },
    h.db as never,
  );

  // Fight Phonix saat endgame kuat: Phoenix Evolved menggunakan power tetap terukur (1.950-2.550) sehingga pemain kuat menang & dapat +50% Evolved Bonus!
  const phonixRes = await rpg.fightBoss(GROUP_JID, USER_A, "phonix", new Date(t0));
  assert.equal(phonixRes.won, true);
  assert.equal(phonixRes.evolved, true);
  assert.equal(phonixRes.bossPower, 2550);
  assert.ok(
    phonixRes.playerPower >= phonixRes.bossPower,
    `Saat menang Evolved, Player (${String(phonixRes.playerPower)}) wajib >= Boss (${String(phonixRes.bossPower)})`,
  );
  assert.match(phonixRes.enchantNote ?? "", /Evolved Boss/i);
  assert.ok(phonixRes.hpLost >= 12);
  assert.equal(phonixRes.swordDurabilityAfter, 96);
  assert.equal(phonixRes.armorDurabilityAfter, 96);

  // Pure per-boss CD: challenging the SAME boss within 9 hours hits fight_phonix CD, while a DIFFERENT boss (.fightkucing) can be challenged immediately!
  await assert.rejects(
    () => rpg.fightBoss(GROUP_JID, USER_A, "phonix", new Date(t0 + 60_000)),
    /menantang lagi dalam/i,
  );
  await assert.rejects(
    () => rpg.fightBoss(GROUP_JID, USER_A, "phonix", new Date(t0 + 8 * 60 * 60_000)),
    /menantang lagi dalam/i,
  );

  const kucingRes = await rpg.fightBoss(GROUP_JID, USER_A, "kucing", new Date(t0 + 60_000));
  assert.equal(kucingRes.won, true);
  assert.equal(kucingRes.autoWon, true);
  assert.ok(kucingRes.playerPower > kucingRes.bossPower);

  // World Boss hard hit cap <= 3400 crit / <= 2800 non-crit + >= 14 HP drain even for Lv.99
  const raid = new RaidFarmBuffBountyService(
    h.profileRepo as never,
    h.txRepo as never,
    { intBetween: (_min, max) => max, chance: () => false }, // non-crit max roll
    h.db as never,
  );
  const nonCritHit = await raid.attackWorldBoss(GROUP_JID, USER_A, t0);
  assert.ok(
    nonCritHit.damageDealt <= WORLD_BOSS_MAX_DAMAGE_PER_HIT,
    `Expected <= ${String(WORLD_BOSS_MAX_DAMAGE_PER_HIT)}, got ${String(nonCritHit.damageDealt)}`,
  );
  assert.ok(nonCritHit.hpLost >= 14);

  const raidCrit = new RaidFarmBuffBountyService(
    h.profileRepo as never,
    h.txRepo as never,
    { intBetween: (_min, max) => max, chance: () => true }, // crit max roll
    h.db as never,
  );
  // Restore HP cleanly first for next cooldown hit check
  const pA = h.profiles.get(`${GROUP_JID}:${USER_A}`);
  assert.ok(pA);
  const stNow = parseRpgState(pA.rpgState);
  stNow.hp = 100;
  pA.rpgState = serializeRpgState(stNow) as never;

  const critHit = await raidCrit.attackWorldBoss(
    GROUP_JID,
    USER_A,
    t0 + WORLD_BOSS_ATTACK_COOLDOWN_MS + 10_000,
  );
  assert.ok(
    critHit.damageDealt <= WORLD_BOSS_MAX_CRIT_DAMAGE_PER_HIT,
    `Expected <= ${String(WORLD_BOSS_MAX_CRIT_DAMAGE_PER_HIT)}, got ${String(critHit.damageDealt)}`,
  );
});

void test("Anti-exploit guards: .megakorupsi debits Bank when wallet=0 & .transfer enforces daily WIB cap", async () => {
  const USER_C = "628333333333@s.whatsapp.net";
  const h = createFullHarness([
    {
      userJid: USER_A,
      level: 150,
      messageCount: 50,
      createdAt: new Date("1969-12-01T00:00:00Z"),
      moneyBalance: 0n, // wallet deliberately emptied via .atmall!
      bankBalance: 100_000_000n,
    },
    {
      userJid: USER_B,
      level: 250,
      messageCount: 50,
      createdAt: new Date("1969-12-01T00:00:00Z"),
      moneyBalance: 0n,
      bankBalance: 0n,
    },
  ]);
  await h.profileRepo.findOrCreate(GROUP_JID, USER_C);
  const profC = h.profiles.get(`${GROUP_JID}:${USER_C}`);
  if (profC) {
    profC.level = 250;
    profC.messageCount = 50;
    profC.createdAt = new Date("1969-12-01T00:00:00Z");
  }

  const econ = new RpgEconomyService(
    h.profileRepo as never,
    h.txRepo as never,
    { intBetween: (min) => min, chance: () => false }, // OTT KPK triggered!
    h.db as never,
  );

  const now = new Date("2026-11-28T05:00:00.000Z");
  const kor = await econ.runCorruption(GROUP_JID, USER_A, true, now);
  assert.equal(kor.success, false);
  // 15% of 100M capped at 12M (mega max fine) auto-debited from Bank when wallet=0!
  assert.equal(kor.amountDelta, -12_000_000n);
  const afterKpk = h.profiles.get(`${GROUP_JID}:${USER_A}`);
  assert.equal(afterKpk?.bankBalance, 88_000_000n);
  assert.ok(
    h.txLogs.some((l) => l.asset === "BANK" && l.note === "megakorupsi_ott_bank_autodebit"),
  );

  // Give USER_A wallet cash & verify daily .transfer cap = 30M + 10*1M = 40M
  if (afterKpk) {
    afterKpk.moneyBalance = 50_000_000n;
  }
  const walletSvc = new WalletBankService(h.profileRepo as never, h.txRepo as never, h.db as never);
  const expectedCap = 25_000_000n;
  assert.equal(getDailyTransferOutCap(150), expectedCap);
  assert.equal(getWeeklyTransferInCap(150), 10_000_000n);
  assert.equal(getWeeklyTransferInCap(250), 25_000_000n);
  // While jailed from megakorupsi, transfer is blocked!
  await assert.rejects(
    () => walletSvc.transferMoney(GROUP_JID, USER_A, USER_B, 1_000_000n, now, { recipientIsMember: true }),
    /ditahan di penjara/i,
  );
  // After 20m jail expires, daily transfer cap works normally
  const afterJail = new Date(now.getTime() + 21 * 60_000);
  await walletSvc.transferMoney(GROUP_JID, USER_A, USER_B, 15_000_000n, afterJail, { recipientIsMember: true });
  const afterOutCooldown = new Date(afterJail.getTime() + 11 * 60_000);
  await walletSvc.transferMoney(GROUP_JID, USER_A, USER_C, 10_000_000n, afterOutCooldown, { recipientIsMember: true });

  // Exceeding sender out cap on same WIB day fails
  const afterSecondOutCooldown = new Date(afterOutCooldown.getTime() + 11 * 60_000);
  await assert.rejects(
    () => walletSvc.transferMoney(GROUP_JID, USER_A, USER_C, 1n, afterSecondOutCooldown, { recipientIsMember: true }),
    InvalidAmountError,
  );

  // Next WIB day (after 24h rolling pair window) resets transfer quota cleanly
  const nextDay = new Date("2026-11-29T06:00:00.000Z");
  const nextDayTf = await walletSvc.transferMoney(GROUP_JID, USER_A, USER_B, 10_000_000n, nextDay, { recipientIsMember: true });
  assert.equal(nextDayTf.amount, 10_000_000n);
});

void test("Lapis 2 Auto-Stabilizer: Property harvest 10% ops tax + Sultan > Rp 200 juta progressive Net Worth auto-wealth tax (maksimal Rp 30 juta)", async () => {
  assert.equal(computeAutoWealthTax(AUTO_WEALTH_TAX_THRESHOLD), 0n);
  // Rp 300 juta: (100jt * 0.35%) = 350rb
  assert.equal(computeAutoWealthTax(300_000_000n), 350_000n);
  // Rp 500 juta: (200jt * 0.35%) + (100jt * 0.75%) = 700rb + 750rb = Rp 1,45 juta
  assert.equal(computeAutoWealthTax(500_000_000n), 1_450_000n);
  // Rp 1 miliar: 700rb + 1,875jt + (350jt * 1.35%) = Rp 7,3 juta
  assert.equal(computeAutoWealthTax(1_000_000_000n), 7_300_000n);
  // Rp 4 miliar+ dibatasi cap harian Rp 30 juta
  assert.equal(computeAutoWealthTax(4_000_000_000n), 30_000_000n);
  assert.equal(computeAutoWealthTax(20_000_000_000n), 30_000_000n);
  assert.equal(computeAutoWealthTax(60_000_000_000n), 30_000_000n);
  assert.equal(computeAutoWealthTax(150_000_000_000n), 30_000_000n);
  assert.equal(computeAutoWealthTax(500_000_000_000n), 30_000_000n);

  const warung = PROPERTY_MAP.get("warung");
  assert.ok(warung);
  const day1 = new Date("2026-11-28T03:00:00.000Z"); // 10:00 WIB
  const day1Plus6h = new Date(day1.getTime() + 6 * 60 * 60 * 1000); // 16:00 WIB (masih hari WIB sama)
  const day2 = new Date("2026-11-29T03:00:00.000Z");

  let sSultan = createDefaultRpgState();
  sSultan.properties = { warung: 2 };
  sSultan.lastPropertyHarvestAt = day1.getTime();

  const h = createFullHarness([
    {
      userJid: USER_A,
      level: 30,
      experience: 45_000, // Epic rank
      moneyBalance: 100_000_000n, // Dompet 100 Jt
      bankBalance: 3_900_000_000n, // Bank 3.9 M -> Total 4.0 Miliar!
      rpgState: serializeRpgState(sSultan),
    },
    {
      userJid: USER_B,
      level: 10,
      moneyBalance: 50_000_000n,
      bankBalance: 100_000_000n, // Total aset di bawah Rp 200 juta
    },
  ]);

  const dailySvc = new DailyClaimService(
    undefined,
    h.profileRepo as never,
    { intBetween: (min) => min, chance: () => false },
    h.db as never,
  );
  const expSvc = new RpgExpansionService(
    h.profileRepo as never,
    h.txRepo as never,
    {} as never,
    {} as never,
    h.db as never,
  );

  // Regular member (< Rp 200 juta) pays ZERO auto-wealth tax on .daily
  const regDaily = await dailySvc.claimDaily(GROUP_JID, USER_B, day1);
  assert.equal(regDaily.autoWealthTaxPaid, 0n);

  // Sultan (100M + daily + 3.9B bank + 2 warung) pays 1.50% Net Worth tax on excess over Rp 200 juta, debited from Bank first!
  const treasuryBefore = h.getTenant().treasuryBalance;
  const sultanDaily = await dailySvc.claimDaily(GROUP_JID, USER_A, day1);
  assert.ok(sultanDaily.autoWealthTaxPaid > 3_000_000n);
  const expectedAfterDailyTotal =
    100_000_000n + sultanDaily.moneyGained + 3_900_000_000n - sultanDaily.autoWealthTaxPaid;
  const profSultan1 = h.profiles.get(`${GROUP_JID}:${USER_A}`);
  assert.ok(profSultan1);
  assert.equal(profSultan1.moneyBalance + profSultan1.bankBalance, expectedAfterDailyTotal);
  assert.equal(h.getTenant().treasuryBalance, treasuryBefore + sultanDaily.autoWealthTaxPaid);

  // Same WIB day .gaji & .panen do NOT double-charge auto-wealth tax, while .panen still charges Warung 5% upkeep
  const sal = await expSvc.claimSalary(GROUP_JID, USER_A, day1);
  assert.equal(sal.autoWealthTaxPaid, 0n);

  const treasuryBeforePanen = h.getTenant().treasuryBalance;
  const panen = await expSvc.harvestProperties(GROUP_JID, USER_A, day1Plus6h);
  const expectedGross = warung.incomePerHour * 12n; // 2 warung * 6 jam
  const expectedOpsTax = (expectedGross * BigInt(warung.upkeepPercent)) / 100n;
  assert.equal(panen.grossMoney, expectedGross);
  assert.equal(panen.operationalTax, expectedOpsTax);
  assert.equal(panen.harvestedMoney, expectedGross - expectedOpsTax);
  assert.equal(panen.autoWealthTaxPaid, 0n);
  assert.equal(h.getTenant().treasuryBalance, treasuryBeforePanen + expectedOpsTax);

  // Next WIB day (.daily) triggers Sultan auto-tax once more
  const sultanDailyDay2 = await dailySvc.claimDaily(GROUP_JID, USER_A, day2);
  assert.ok(sultanDailyDay2.autoWealthTaxPaid > 2_900_000n);
});
