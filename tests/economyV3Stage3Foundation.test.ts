import assert from "node:assert/strict";
import test from "node:test";

import { INITIAL_MONEY_BALANCE } from "../src/repositories/groupMemberProfile.repository";
import { CareerPrestigeService } from "../src/services/rpg/careerPrestige.service";
import { computeLevelUpRewards } from "../src/services/member/level.service";
import { capXpBoost } from "../src/services/member/economy/xpBoost.policy";
import { PeriodicRewardService } from "../src/services/member/periodicReward.service";
import { resolveDepositoBreakdown } from "../src/services/rpg/economy/deposito.service";
import { DEFAULT_GROUP_TREASURY, RpgEconomyService } from "../src/services/rpg/rpgEconomy.service";
import { RpgInfiniteService } from "../src/services/rpg/rpgInfinite.service";
import { PROPERTY_CATALOG } from "../src/services/rpg/rpgExpansionCatalog";
import {
  createDefaultRpgState,
  parseRpgState,
  serializeRpgState,
  withDeposito,
  withPropertyDelta,
} from "../src/services/rpg/rpgState";
import { computeLevelMoneyMultiplier } from "../src/utils/currency";
import { buildMemberProfile } from "./helpers/factories";
import { createInMemoryHarness } from "./helpers/rpgExpansion.fixture";

void test("saldo awal dan pengali level mengikuti skala Season", () => {
  assert.equal(INITIAL_MONEY_BALANCE, 25_000n);
  assert.equal(DEFAULT_GROUP_TREASURY, 500_000_000n);
  assert.equal(buildMemberProfile().moneyBalance, INITIAL_MONEY_BALANCE);
  assert.equal(computeLevelMoneyMultiplier(1), 1);
  assert.equal(computeLevelMoneyMultiplier(50), 1.23);
  assert.equal(computeLevelMoneyMultiplier(250), 1.59);
  assert.equal(computeLevelMoneyMultiplier(1000), 2.08);
});

void test("hadiah level menerapkan bonus kelipatan dan batas uang", () => {
  assert.deepEqual(computeLevelUpRewards(1, 3), {
    moneyGained: 37_500n,
    pointsGained: 10,
    limitGained: 0,
  });
  assert.deepEqual(computeLevelUpRewards(1, 5), {
    moneyGained: 81_000n,
    pointsGained: 20,
    limitGained: 1,
  });
  assert.deepEqual(computeLevelUpRewards(9, 10), {
    moneyGained: 60_000n,
    pointsGained: 5,
    limitGained: 1,
  });
  assert.deepEqual(computeLevelUpRewards(24, 25), {
    moneyGained: 52_500n,
    pointsGained: 6,
    limitGained: 2,
  });
  assert.deepEqual(computeLevelUpRewards(49, 50), {
    moneyGained: 270_000n,
    pointsGained: 7,
    limitGained: 2,
  });
  assert.equal(computeLevelUpRewards(998, 999).moneyGained, 400_000n);
  assert.equal(computeLevelUpRewards(999, 1000).moneyGained, 1_200_000n);
});

void test("gabungan bonus XP termasuk legacy tidak melampaui dua kali dasar", () => {
  assert.equal(capXpBoost(100, 190, 5), 200);
  assert.equal(capXpBoost(100, 400, 5), 200);
  assert.equal(capXpBoost(100, 100, 99), 105);
});

void test("klaim mingguan menolak akun sebelum genap tujuh hari", async () => {
  const now = new Date("2026-12-01T00:00:00Z");
  const profile = buildMemberProfile({ createdAt: new Date(now.getTime() - 7 * 86_400_000 + 1) });
  const service = new PeriodicRewardService(
    { findOrCreate: async () => profile },
    { intBetween: (min) => min, chance: () => false },
    { $transaction: async (fn) => fn({} as never) },
  );
  await assert.rejects(() => service.claimWeekly("g@g.us", "u@s.net", now), /7 hari/);
});

void test("deposito menghitung bunga dan penalti pada batas tiga hari", () => {
  const start = Date.parse("2026-12-01T00:00:00Z");
  const state = withDeposito(createDefaultRpgState(), {
    principal: "100000000",
    depositedAt: start,
    ratePercent: 1.5,
  });
  const early = resolveDepositoBreakdown(state, start + 2 * 86_400_000);
  assert.equal(early.accruedInterest, 3_000_000n);
  assert.equal(early.earlyPenalty, 5_000_000n);
  assert.equal(early.totalWithdrawValue, 98_000_000n);
  const mature = resolveDepositoBreakdown(state, start + 3 * 86_400_000);
  assert.equal(mature.accruedInterest, 4_500_000n);
  assert.equal(mature.earlyPenalty, 0n);
  assert.equal(mature.totalWithdrawValue, 104_500_000n);
});

void test("sembilan tier properti memenuhi kisaran hasil bersih harian", () => {
  assert.equal(PROPERTY_CATALOG.length, 9);
  assert.equal(PROPERTY_CATALOG[0]?.price, 1_500_000n);
  assert.equal(PROPERTY_CATALOG[8]?.price, 360_000_000n);
  for (const property of PROPERTY_CATALOG) {
    const netDay = (property.incomePerHour * 24n * BigInt(100 - property.upkeepPercent)) / 100n;
    assert.ok(netDay * 1_000n >= property.price * 90n, property.id);
    assert.ok(netDay * 1_000n <= property.price * 125n, property.id);
    assert.ok(property.upkeepPercent >= 5 && property.upkeepPercent <= 21);
  }
});

void test("pencairan deposito menerapkan penalti dan mempertahankan saldo transaksi", async () => {
  const start = new Date("2026-12-01T00:00:00Z");
  const { service } = createInMemoryHarness([
    {
      groupJid: "120@g.us",
      userJid: "6281@s.whatsapp.net",
      moneyBalance: 150_000_000n,
    },
  ]);
  await service.openDeposito("120@g.us", "6281@s.whatsapp.net", 100_000_000n, start);
  const result = await service.withdrawDeposito(
    "120@g.us",
    "6281@s.whatsapp.net",
    new Date(start.getTime() + 2 * 86_400_000),
  );
  assert.equal(result.earlyPenalty, 5_000_000n);
  assert.equal(result.interest, 3_000_000n);
  assert.equal(result.totalReceived, 98_000_000n);
  assert.equal(result.currentMoney, 148_000_000n);
});

void test("jual properti menolak sebelum satu jam sedangkan beli mengauto-panen hasil tertunda", async () => {
  const start = new Date("2026-12-01T00:00:00Z");
  const { service } = createInMemoryHarness([
    {
      groupJid: "120@g.us",
      userJid: "6281@s.whatsapp.net",
      moneyBalance: 30_000_000n,
    },
  ]);
  await service.buyProperty("120@g.us", "6281@s.whatsapp.net", "warung", 1, start);
  const early = new Date(start.getTime() + 59 * 60_000);
  await assert.rejects(
    () => service.sellProperty("120@g.us", "6281@s.whatsapp.net", "warung", 1, early),
    /masa panen/,
  );
  const buySecond = await service.buyProperty(
    "120@g.us",
    "6281@s.whatsapp.net",
    "warung",
    1,
    early,
  );
  assert.equal(buySecond.ownedAfter, 2);
  assert.equal(buySecond.autoHarvested, 7_567n);
  const result = await service.harvestProperties(
    "120@g.us",
    "6281@s.whatsapp.net",
    new Date(early.getTime() + 6 * 60 * 60_000),
  );
  assert.equal(result.grossMoney, 97_200n);
  assert.equal(result.operationalTax, 4_860n);
  assert.equal(result.harvestedMoney, 92_340n);
});

void test("karir maksimal 4 shift/hari, kerja/adventure melandai 50%, dan korupsi cek level, kas & kekayaan", async () => {
  const now = new Date("2026-12-01T10:00:00+07:00");
  const dateKey = "2026-12-01";
  const capState = createDefaultRpgState();
  capState.career = { jobId: "kurir", level: 1, shiftsDone: 4 };
  capState.dailyActivity = {
    dateKey,
    jobCount: 6,
    adventureCount: 5,
    shiftCount: 4,
    alchemyXp: 0,
    petCareXp: 0,
    worldBossHits: 0,
    paidSinkXp: 0,
    farmXp: 0,
    giveawayReceived: "0",
  };
  capState.properties = { kota: 1 };

  let profile = buildMemberProfile({
    id: "st3-u1",
    groupJid: "120@g.us",
    userJid: "6281@s.whatsapp.net",
    level: 10,
    moneyBalance: 1_000_000n,
    bankBalance: 0n,
    rpgState: serializeRpgState(capState),
  });
  let treasuryBalance = 20_000n;
  const tx = {
    tenantGroup: {
      findUnique: async () => Promise.resolve({ treasuryBalance }),
      update: async ({ data }: { data: { treasuryBalance: bigint } }) => {
        treasuryBalance = data.treasuryBalance;
        return Promise.resolve({ treasuryBalance });
      },
    },
    groupMemberProfile: {
      update: async ({ data }: { data: Record<string, unknown> }) => {
        const next = { ...profile };
        const mOp = data.moneyBalance as { increment?: bigint; decrement?: bigint } | undefined;
        if (mOp?.increment) next.moneyBalance += mOp.increment;
        if (mOp?.decrement) next.moneyBalance -= mOp.decrement;
        if ("rpgState" in data) next.rpgState = data.rpgState as typeof next.rpgState;
        profile = next;
        return { ...profile };
      },
      updateMany: async ({ data }: { data: Record<string, unknown> }) => {
        const next = { ...profile };
        const mOp = data.moneyBalance as { increment?: bigint; decrement?: bigint } | undefined;
        if (mOp?.increment) next.moneyBalance += mOp.increment;
        if (mOp?.decrement) next.moneyBalance -= mOp.decrement;
        if ("rpgState" in data) next.rpgState = data.rpgState as typeof next.rpgState;
        profile = next;
        return { count: 1 };
      },
      findUniqueOrThrow: async () => ({ ...profile }),
    },
    groupMemberTransaction: { createMany: async () => Promise.resolve() },
  };
  const profileRepo = { findOrCreate: async () => Promise.resolve({ ...profile }) } as never;
  const txRepo = { create: async () => Promise.resolve() } as never;
  const db = { $transaction: async <T>(fn: (arg: typeof tx) => Promise<T>) => fn(tx) } as never;
  const random = { intBetween: (min: number) => min, chance: () => false };

  // 1. Batas 4 shift/hari menolak shift ke-5
  const careerSvc = new CareerPrestigeService(profileRepo, txRepo, undefined as never, db);
  await assert.rejects(
    () => careerSvc.workShift("120@g.us", "6281@s.whatsapp.net", now),
    /4 shift\/hari/,
  );

  // 2. Kerja & adventure ke-6/ke-7 kena pelandaian hasil 50%
  const rpgSvc = new RpgEconomyService(profileRepo, txRepo, random, db);
  const jobRes = await rpgSvc.runJob("120@g.us", "6281@s.whatsapp.net", "kerja", now);
  assert.match(jobRes.story, /Tenaga lelah/);
  assert.ok(jobRes.moneyGained <= 25_000n);

  const infSvc = new RpgInfiniteService(profileRepo, txRepo, random, db);
  const advRes = await infSvc.runAdventure("120@g.us", "6281@s.whatsapp.net", now);
  assert.ok(advRes.moneyGained <= 35_000n);

  // 3. Korupsi menolak level < 25, megakorupsi menolak level < 75, & korupsi menolak kas kritis (< 60rb)
  await assert.rejects(
    () => rpgSvc.runCorruption("120@g.us", "6281@s.whatsapp.net", false, now),
    /Level 25/,
  );
  profile = { ...profile, level: 74 };
  await assert.rejects(
    () => rpgSvc.runCorruption("120@g.us", "6281@s.whatsapp.net", true, now),
    /Level 75/,
  );
  treasuryBalance = 20_000n;
  profile = {
    ...profile,
    level: 75,
    rpgState: serializeRpgState(withPropertyDelta(createDefaultRpgState(), "kota", 1)),
  };
  await assert.rejects(
    () => rpgSvc.runCorruption("120@g.us", "6281@s.whatsapp.net", false, now),
    /Kas grup sedang kosong/,
  );
  treasuryBalance = 100_000_000n;
  await assert.rejects(
    () => rpgSvc.runCorruption("120@g.us", "6281@s.whatsapp.net", true, now),
    /Kas grup sedang kosong/,
  );

  // 4. OTT KPK menghitung denda 3% Net Worth (properti dihitung 65% nilai jual = 234M + 1M = 235M -> 7.05M) & catat sisa ke pendingWealthTax
  treasuryBalance = 150_000_000n;
  profile = { ...profile, moneyBalance: 1_000_000n, bankBalance: 0n };
  const ott = await rpgSvc.runCorruption("120@g.us", "6281@s.whatsapp.net", true, now);
  assert.equal(ott.success, false);
  assert.equal(ott.amountDelta, -7_050_000n);
  assert.equal(profile.moneyBalance, 0n);
  assert.equal(parseRpgState(profile.rpgState).pendingWealthTax, "6050000");
});
