import {
  MemberTransactionAsset,
  MemberTransactionType,
  type GroupMemberProfile,
} from "@prisma/client";

import { GroupMemberProfileRepository } from "../../repositories/groupMemberProfile.repository";
import { prisma } from "../../repositories/prismaClient";
import { clampMoneyCredit } from "../../utils/currency";
import { applyGroupXpEvent } from "../group/groupXpEvent.cache";
import { MONTHLY_COOLDOWN_MS, WEEKLY_COOLDOWN_MS } from "../rpg/cooldownCatalog";
import { applyPrestigeMoneyBoost, applyPrestigeXpBoost } from "../rpg/careerPrestigeCatalog";
import { parseRpgState } from "../rpg/rpgState";
import { generateCorrelationId, MAX_SAFE_ECONOMY_INT } from "./memberEconomy.service";
import { resolveRank, type MemberRank } from "./rank.service";
import { defaultRandom, type RandomProvider } from "./randomProvider";

export { MONTHLY_COOLDOWN_MS, WEEKLY_COOLDOWN_MS };

export const WEEKLY_REWARD_CONFIG = {
  MONEY_MIN: 5_000_000,
  MONEY_MAX: 8_000_000,
  POINTS_MIN: 350,
  POINTS_MAX: 650,
  XP: 800,
  LIMIT: 8,
} as const;

export const MONTHLY_REWARD_CONFIG = {
  MONEY_MIN: 20_000_000,
  MONEY_MAX: 32_000_000,
  POINTS_MIN: 1_200,
  POINTS_MAX: 2_400,
  XP: 3_000,
  LIMIT: 25,
} as const;

export const PERIODIC_RANK_MULTIPLIERS: Record<
  MemberRank,
  { moneyMultPct: number; xpMultPct: number; extraLimit: number }
> = {
  Warrior: { moneyMultPct: 100, xpMultPct: 100, extraLimit: 0 },
  Elite: { moneyMultPct: 150, xpMultPct: 150, extraLimit: 2 },
  Master: { moneyMultPct: 220, xpMultPct: 200, extraLimit: 4 },
  Grandmaster: { moneyMultPct: 320, xpMultPct: 280, extraLimit: 6 },
  Epic: { moneyMultPct: 450, xpMultPct: 380, extraLimit: 10 },
  Legend: { moneyMultPct: 650, xpMultPct: 550, extraLimit: 15 },
  Mythic: { moneyMultPct: 900, xpMultPct: 800, extraLimit: 22 },
  "Mythical Honor": { moneyMultPct: 1_400, xpMultPct: 1_200, extraLimit: 30 },
  "Mythical Glory": { moneyMultPct: 2_000, xpMultPct: 1_800, extraLimit: 40 },
  "Immortal [MAX]": { moneyMultPct: 3_000, xpMultPct: 2_800, extraLimit: 55 },
};

export class PeriodicCooldownError extends Error {
  constructor(
    public readonly period: "weekly" | "monthly",
    public readonly remainingMs: number,
  ) {
    super(`Bonus ${period} masih dalam masa tunggu.`);
    this.name = "PeriodicCooldownError";
  }
}

export interface PeriodicClaimResult {
  period: "weekly" | "monthly";
  rank: MemberRank;
  moneyGained: bigint;
  pointsGained: number;
  xpGained: number;
  limitGained: number;
  currentMoney: bigint;
  currentPoints: number;
  currentLimit: number;
  currentXp: number;
}

interface PeriodicProfileStore {
  findOrCreate(groupJid: string, userJid: string, tx?: unknown): Promise<GroupMemberProfile>;
}

interface PeriodicTx {
  groupMemberProfile: {
    updateMany(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }): Promise<{ count: number }>;
    findUniqueOrThrow(args: { where: Record<string, unknown> }): Promise<GroupMemberProfile>;
  };
  groupMemberTransaction?: {
    createMany(args: {
      data: {
        profileId: string;
        groupJid: string;
        userJid: string;
        asset: MemberTransactionAsset;
        type: MemberTransactionType;
        amount: number | bigint;
        balanceBefore: number | bigint;
        balanceAfter: number | bigint;
        correlationId: string;
      }[];
    }): Promise<{ count: number }>;
  };
}

interface PeriodicDb {
  $transaction<T>(fn: (tx: PeriodicTx) => Promise<T>): Promise<T>;
}

export class PeriodicRewardService {
  constructor(
    private readonly profileRepo: PeriodicProfileStore = new GroupMemberProfileRepository(),
    private readonly random: RandomProvider = defaultRandom,
    private readonly db: PeriodicDb = prisma,
  ) {}

  claimWeekly(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<PeriodicClaimResult> {
    return this.claimPeriodic("weekly", groupJid, userJid, now);
  }

  claimMonthly(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<PeriodicClaimResult> {
    return this.claimPeriodic("monthly", groupJid, userJid, now);
  }

  private async claimPeriodic(
    period: "weekly" | "monthly",
    groupJid: string,
    userJid: string,
    now: Date,
  ): Promise<PeriodicClaimResult> {
    const isWeekly = period === "weekly";
    const cooldownMs = isWeekly ? WEEKLY_COOLDOWN_MS : MONTHLY_COOLDOWN_MS;
    const config = isWeekly ? WEEKLY_REWARD_CONFIG : MONTHLY_REWARD_CONFIG;
    const fieldName = isWeekly ? "lastWeeklyClaimAt" : "lastMonthlyClaimAt";
    const txType = isWeekly
      ? MemberTransactionType.WEEKLY_REWARD
      : MemberTransactionType.MONTHLY_REWARD;

    const baseMoneyRaw = BigInt(this.random.intBetween(config.MONEY_MIN, config.MONEY_MAX));
    const basePointsRaw = this.random.intBetween(config.POINTS_MIN, config.POINTS_MAX);
    const correlationId = generateCorrelationId();
    const cutoff = new Date(now.getTime() - cooldownMs);

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const lastClaim = isWeekly ? profile.lastWeeklyClaimAt : profile.lastMonthlyClaimAt;

      if (lastClaim !== null) {
        const elapsed = now.getTime() - lastClaim.getTime();
        if (elapsed < cooldownMs) {
          throw new PeriodicCooldownError(period, cooldownMs - elapsed);
        }
      }

      const rank = resolveRank(profile.experience);
      const mult = PERIODIC_RANK_MULTIPLIERS[rank];
      const state = parseRpgState(profile.rpgState);

      const rankScaledMoney = (baseMoneyRaw * BigInt(mult.moneyMultPct)) / 100n;
      const prestigeMoney = applyPrestigeMoneyBoost(rankScaledMoney, state.prestige);
      const moneyGained = clampMoneyCredit(profile.moneyBalance, prestigeMoney);

      const scaledPoints = Math.round((basePointsRaw * Math.min(400, mult.moneyMultPct)) / 100);
      const pointsGained = Math.min(
        scaledPoints,
        Math.max(0, MAX_SAFE_ECONOMY_INT - profile.pointsBalance),
      );

      const rankScaledXp = Math.round((config.XP * mult.xpMultPct) / 100);
      const xpGained = applyGroupXpEvent(
        groupJid,
        applyPrestigeXpBoost(rankScaledXp, state.prestige),
        now.getTime(),
      );

      const limitGained = config.LIMIT + mult.extraLimit * (isWeekly ? 1 : 3);

      const updateResult = await tx.groupMemberProfile.updateMany({
        where: {
          id: profile.id,
          OR: [{ [fieldName]: null }, { [fieldName]: { lte: cutoff } }],
        },
        data: {
          moneyBalance: { increment: moneyGained },
          totalMoneyEarned: { increment: moneyGained },
          pointsBalance: { increment: pointsGained },
          totalPointsEarned: { increment: pointsGained },
          experience: { increment: xpGained },
          limitBalance: { increment: limitGained },
          totalLimitsEarned: { increment: limitGained },
          [fieldName]: now,
        },
      });

      if (updateResult.count === 0) {
        throw new PeriodicCooldownError(period, cooldownMs);
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({
        where: { id: profile.id },
      });

      if (tx.groupMemberTransaction?.createMany) {
        await tx.groupMemberTransaction.createMany({
          data: [
            {
              profileId: profile.id,
              groupJid,
              userJid,
              asset: MemberTransactionAsset.MONEY,
              type: txType,
              amount: moneyGained,
              balanceBefore: profile.moneyBalance,
              balanceAfter: updated.moneyBalance,
              correlationId,
            },
            {
              profileId: profile.id,
              groupJid,
              userJid,
              asset: MemberTransactionAsset.POINT,
              type: txType,
              amount: pointsGained,
              balanceBefore: profile.pointsBalance,
              balanceAfter: updated.pointsBalance,
              correlationId,
            },
            {
              profileId: profile.id,
              groupJid,
              userJid,
              asset: MemberTransactionAsset.EXPERIENCE,
              type: txType,
              amount: xpGained,
              balanceBefore: profile.experience,
              balanceAfter: updated.experience,
              correlationId,
            },
            {
              profileId: profile.id,
              groupJid,
              userJid,
              asset: MemberTransactionAsset.LIMIT,
              type: txType,
              amount: limitGained,
              balanceBefore: profile.limitBalance,
              balanceAfter: updated.limitBalance,
              correlationId,
            },
          ],
        });
      }

      return {
        period,
        rank,
        moneyGained,
        pointsGained,
        xpGained,
        limitGained,
        currentMoney: updated.moneyBalance,
        currentPoints: updated.pointsBalance,
        currentLimit: updated.limitBalance,
        currentXp: updated.experience,
      };
    });
  }
}

export const periodicRewardService = new PeriodicRewardService();
