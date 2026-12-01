import assert from "node:assert/strict";
import test from "node:test";
import { commandRouter } from "../src/commands";
import { GroupMemberProfileRepository, INITIAL_LIMIT_BALANCE, INITIAL_MONEY_BALANCE } from "../src/repositories/groupMemberProfile.repository";
import { calculateReachableLevel, computeLevelUpRewards, LevelService, xpRequiredForLevel } from "../src/services/member/level.service";
import { LimitPurchaseService, LIMIT_PRICE_POINTS } from "../src/services/member/limitPurchase.service";
import { PeriodicCooldownError, PeriodicRewardService } from "../src/services/member/periodicReward.service";
import { InsufficientPointsError } from "../src/types/memberEconomy";
import { formatRemainingDuration, formatRupiah, parseAmountOrAll, parsePositiveBigIntMoneyInput, parsePositiveMoneyInput } from "../src/utils/currency";
import { buildMemberProfile } from "./helpers/factories";

void test("Default limit & money constants and idempotent legacy top-up query", async () => {
  assert.equal(INITIAL_LIMIT_BALANCE, 100);
  assert.equal(INITIAL_MONEY_BALANCE, 25_000n);

  const calls: unknown[] = [];
  const repo = new GroupMemberProfileRepository({
    groupMemberProfile: {
      updateMany: (args: unknown) => {
        calls.push(args);
        return Promise.resolve({ count: 14 });
      },
    },
  } as never);

  const count = await repo.topUpLegacyMembersToMinimumLimit();
  assert.equal(count, 14);
  assert.deepEqual(calls[0], {
    where: {
      totalLimitsEarned: { lt: 100 },
      limitBalance: { lt: 100 },
    },
    data: {
      limitBalance: 100,
      totalLimitsEarned: 100,
    },
  });
});

void test("Currency parser & formatter handle shortcuts (k, jt, m, b, t, all) and rupiah formatting", () => {
  assert.equal(formatRupiah(25000), "Rp 25.000");
  assert.equal(formatRupiah(12_500_000n), "Rp 12.500.000");
  assert.equal(parsePositiveMoneyInput("50000"), 50_000);
  assert.equal(parsePositiveMoneyInput("50.000"), 50_000);
  assert.equal(parsePositiveMoneyInput("25k"), 25_000);
  assert.equal(parsePositiveMoneyInput("1.5jt"), 1_500_000);
  assert.equal(parsePositiveMoneyInput("1m"), 1_000_000_000);
  assert.equal(parsePositiveBigIntMoneyInput("2m"), 2_000_000_000n);
  assert.equal(parsePositiveBigIntMoneyInput("5b"), 5_000_000_000n);
  assert.equal(parsePositiveBigIntMoneyInput("2.4t"), 2_400_000_000_000n);
  assert.equal(parsePositiveMoneyInput("-500"), null);
  assert.equal(parsePositiveMoneyInput("abc"), null);
  assert.equal(parseAmountOrAll("all"), "all");
  assert.equal(parseAmountOrAll("SEMUA"), "all");
  assert.equal(parseAmountOrAll("10k"), 10_000);
  assert.match(formatRemainingDuration(2 * 86_400_000 + 3 * 3_600_000), /2 hari 3 jam/);
});

void test("LevelService: XP thresholds and multi-level claim grant Sultan money, points, and limits", async () => {
  assert.equal(xpRequiredForLevel(1), 0);
  assert.equal(xpRequiredForLevel(2), 110);
  assert.equal(xpRequiredForLevel(3), 230);
  assert.equal(calculateReachableLevel(0), 1);
  assert.equal(calculateReachableLevel(230), 3);

  const rewards = computeLevelUpRewards(1, 3);
  assert.equal(rewards.moneyGained, 37_500n);
  assert.equal(rewards.pointsGained, 10);
  assert.equal(rewards.limitGained, 0);

  let currentProfile = buildMemberProfile({
    id: "p-lvl",
    level: 1,
    experience: 250,
    moneyBalance: 25_000n,
    pointsBalance: 100,
    limitBalance: 100,
  });

  const service = new LevelService(
    { findOrCreate: () => Promise.resolve({ ...currentProfile }) },
    {
      $transaction: <T>(fn: (tx: never) => Promise<T>) =>
        fn({
          groupMemberProfile: {
            updateMany: (args: { data: Record<string, unknown> }) => {
              const lvl = args.data.level as number;
              const incMoney = (args.data.moneyBalance as { increment: bigint }).increment;
              const incPts = (args.data.pointsBalance as { increment: number }).increment;
              const incLim = (args.data.limitBalance as { increment: number }).increment;
              currentProfile = {
                ...currentProfile,
                level: lvl,
                moneyBalance: currentProfile.moneyBalance + incMoney,
                pointsBalance: currentProfile.pointsBalance + incPts,
                limitBalance: currentProfile.limitBalance + incLim,
              };
              return Promise.resolve({ count: 1 });
            },
            findUniqueOrThrow: () => Promise.resolve({ ...currentProfile }),
          },
          groupMemberTransaction: {
            createMany: () => Promise.resolve({ count: 3 }),
          },
        } as never),
    },
  );

  const res = await service.claimLevelUp("g@g.us", "u@s.net");
  assert.equal(res.leveledUp, true);
  assert.equal(res.oldLevel, 1);
  assert.equal(res.newLevel, 3);
  assert.equal(res.levelsGained, 2);
  assert.equal(res.moneyGained, 37_500n);
  assert.equal(res.pointsGained, 10);
  assert.equal(res.limitGained, 0);

  // Second call with same XP should not level up again
  const second = await service.claimLevelUp("g@g.us", "u@s.net");
  assert.equal(second.leveledUp, false);

  // High-level milestone scaling in V3 Season 30d
  const lv10Reward = computeLevelUpRewards(9, 10);
  assert.equal(lv10Reward.moneyGained, 60_000n);
  assert.equal(lv10Reward.limitGained, 1);
  const lv200Reward = computeLevelUpRewards(199, 200);
  assert.equal(lv200Reward.moneyGained, 945_000n);
  assert.equal(lv200Reward.pointsGained, 15);
  assert.equal(lv200Reward.limitGained, 2);
});

void test("PeriodicRewardService: weekly & monthly rewards enforce cooldown with V3 Season scale", async () => {
  let profile = buildMemberProfile({
    id: "p-per",
    moneyBalance: 25_000n,
    pointsBalance: 100,
    limitBalance: 100,
    experience: 0,
    createdAt: new Date("2026-11-01T00:00:00Z"),
    lastWeeklyClaimAt: null,
    lastMonthlyClaimAt: null,
  });

  const service = new PeriodicRewardService(
    { findOrCreate: () => Promise.resolve({ ...profile }) },
    { intBetween: (min) => min, chance: () => false },
    {
      $transaction: <T>(fn: (tx: never) => Promise<T>) =>
        fn({
          groupMemberProfile: {
            updateMany: (args: { data: Record<string, unknown> }) => {
              profile = {
                ...profile,
                moneyBalance:
                  profile.moneyBalance + (args.data.moneyBalance as { increment: bigint }).increment,
                pointsBalance:
                  profile.pointsBalance + (args.data.pointsBalance as { increment: number }).increment,
                limitBalance:
                  profile.limitBalance + (args.data.limitBalance as { increment: number }).increment,
                experience:
                  profile.experience + (args.data.experience as { increment: number }).increment,
                lastWeeklyClaimAt:
                  (args.data.lastWeeklyClaimAt as Date | undefined) ?? profile.lastWeeklyClaimAt,
                lastMonthlyClaimAt:
                  (args.data.lastMonthlyClaimAt as Date | undefined) ?? profile.lastMonthlyClaimAt,
              };
              return Promise.resolve({ count: 1 });
            },
            findUniqueOrThrow: () => Promise.resolve({ ...profile }),
          },
          groupMemberTransaction: {
            createMany: () => Promise.resolve({ count: 4 }),
          },
        } as never),
    },
  );

  const now = new Date("2026-11-28T05:00:00Z");
  const weekly = await service.claimWeekly("g@g.us", "u@s.net", now);
  assert.equal(weekly.rank, "Warrior");
  assert.equal(weekly.moneyGained, 250_000n);
  assert.equal(weekly.pointsGained, 120);
  assert.equal(weekly.limitGained, 4);

  await assert.rejects(
    () => service.claimWeekly("g@g.us", "u@s.net", new Date(now.getTime() + 60_000)),
    PeriodicCooldownError,
  );

  const monthly = await service.claimMonthly("g@g.us", "u@s.net", now);
  // Weekly granted +800 XP (>= 500 Elite threshold), so monthly resolves Elite rank (150% money, 250 base pts, 10+2 limit)
  assert.equal(monthly.rank, "Elite");
  assert.equal(monthly.moneyGained, 1_500_000n);
  assert.equal(monthly.pointsGained, 250);
  assert.equal(monthly.limitGained, 12);
});

void test("LimitPurchaseService.buyAllLimits buys maximum affordable limits", async () => {
  let profile = buildMemberProfile({
    id: "p-buyall",
    pointsBalance: 350,
    limitBalance: 100,
  });

  const service = new LimitPurchaseService(
    { findOrCreate: () => Promise.resolve({ ...profile }) },
    { create: () => Promise.resolve({}) },
    {
      $transaction: <T>(fn: (tx: never) => Promise<T>) =>
        fn({
          groupMemberProfile: {
            updateMany: (args: { data: Record<string, unknown> }) => {
              const dec = (args.data.pointsBalance as { decrement: number }).decrement;
              const inc = (args.data.limitBalance as { increment: number }).increment;
              profile = {
                ...profile,
                pointsBalance: profile.pointsBalance - dec,
                limitBalance: profile.limitBalance + inc,
              };
              return Promise.resolve({ count: 1 });
            },
            findUniqueOrThrow: () => Promise.resolve({ ...profile }),
          },
        } as never),
    },
  );

  const result = await service.buyAllLimits("g@g.us", "u@s.net");
  assert.equal(result.limitsBought, Math.floor(350 / LIMIT_PRICE_POINTS));
  assert.equal(result.pointsSpent, 300);
  assert.equal(result.currentPoints, 50);
  assert.equal(result.currentLimit, 103);

  await assert.rejects(
    () => service.buyAllLimits("g@g.us", "u@s.net"),
    InsufficientPointsError,
  );
});

void test("Phase 1 commands are registered in commandRouter", () => {
  for (const cmd of [
    "dompet",
    "wallet",
    "atm",
    "atmall",
    "pull",
    "pullall",
    "transfer",
    "tf",
    "tukar",
    "weekly",
    "monthly",
    "levelup",
    "buy",
    "buyall",
    "toprich",
    "leaderboard",
  ]) {
    assert.equal(commandRouter.has(cmd), true, `Command .${cmd} harus terdaftar di commandRouter`);
  }
});
