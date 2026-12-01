import { MemberEconomyService } from "../../member/memberEconomy.service";
import { DuplicateOperationError } from "../../../types/memberEconomy";
import type { GameWinInput, GameWinSettlement } from "../../member/economy/gameRewardsEconomy";

interface EconomyService {
  awardGameWinBundle?(input: GameWinInput): Promise<GameWinSettlement>;
  creditPoints(input: {
    groupJid: string;
    userJid: string;
    amount: number;
    type: "GAME_REWARD";
    idempotencyKey?: string;
    correlationId?: string;
    note?: string;
  }): Promise<unknown>;
  creditXp(input: {
    groupJid: string;
    userJid: string;
    amount: number;
    type: "GAME_REWARD";
    idempotencyKey?: string;
    correlationId?: string;
    note?: string;
  }): Promise<unknown>;
  creditMoney?(input: {
    groupJid: string;
    userJid: string;
    amount: bigint;
    type: "GAME_REWARD";
    scaleByLevel?: boolean;
    idempotencyKey?: string;
    correlationId?: string;
    note?: string;
  }): Promise<{ amountCredited: bigint; levelMultiplier?: number } | null | undefined>;
  recordGameResult(input: {
    groupJid: string;
    userJid: string;
    won: boolean;
    idempotencyKey?: string;
    correlationId?: string;
  }): Promise<unknown>;
}

export interface GameRewardResult {
  points: number;
  xp: number;
  money: bigint;
  levelMultiplier?: number;
  capped?: boolean;
  reason?: "ok" | "cooldown" | "daily_cap";
  remainingCooldownMs?: number;
}

export class RewardBase {
  constructor(protected readonly economy: EconomyService = new MemberEconomyService()) {}


  // ---- Private helpers ----

  protected async awardWinBundle(
    groupJid: string,
    userJid: string,
    baseKey: string,
    points: number,
    xp: number,
    baseMoney: bigint,
    correlationId: string,
    notePrefix: string,
    quotaRoundId?: string,
    recordResult = true,
  ): Promise<GameRewardResult> {
    if (this.economy.awardGameWinBundle) {
      try {
        return await this.economy.awardGameWinBundle({
          groupJid, userJid, points, xp, money: baseMoney,
          idempotencyKey: baseKey, correlationId, note: notePrefix, quotaRoundId, recordResult,
        });
      } catch (error: unknown) {
        if (error instanceof DuplicateOperationError) return { points: 0, xp: 0, money: 0n };
        throw error;
      }
    }
    if (points > 0) await this.creditSafe(
      groupJid,
      userJid,
      points,
      baseKey,
      correlationId,
      `${notePrefix}-points`,
    );
    if (xp > 0) await this.creditXpSafe(
      groupJid,
      userJid,
      xp,
      `${baseKey}:xp`,
      correlationId,
      `${notePrefix}-xp`,
    );
    const moneyRes = await this.creditMoneySafe(
      groupJid,
      userJid,
      baseMoney,
      `${baseKey}:money`,
      correlationId,
      `${notePrefix}-money`,
    );
    if (recordResult) await this.recordGameSafe(groupJid, userJid, true, `${baseKey}:stat`, correlationId);
    return {
      points,
      xp,
      money: moneyRes.amountCredited,
      levelMultiplier: moneyRes.levelMultiplier,
    };
  }

  protected async creditSafe(
    groupJid: string,
    userJid: string,
    amount: number,
    idempotencyKey: string,
    correlationId: string,
    note: string,
  ): Promise<boolean> {
    try {
      await this.economy.creditPoints({
        groupJid,
        userJid,
        amount,
        type: "GAME_REWARD",
        idempotencyKey,
        correlationId,
        note,
      });
      return true;
    } catch (error: unknown) {
      if (error instanceof DuplicateOperationError) return false;
      throw error;
    }
  }

  protected async creditXpSafe(
    groupJid: string,
    userJid: string,
    amount: number,
    idempotencyKey: string,
    correlationId: string,
    note: string,
  ): Promise<boolean> {
    try {
      await this.economy.creditXp({
        groupJid,
        userJid,
        amount,
        type: "GAME_REWARD",
        idempotencyKey,
        correlationId,
        note,
      });
      return true;
    } catch (error: unknown) {
      if (error instanceof DuplicateOperationError) return false;
      throw error;
    }
  }

  protected async creditMoneySafe(
    groupJid: string,
    userJid: string,
    baseAmount: bigint,
    idempotencyKey: string,
    correlationId: string,
    note: string,
  ): Promise<{ amountCredited: bigint; levelMultiplier: number }> {
    if (baseAmount <= 0n || typeof this.economy.creditMoney !== "function") {
      return { amountCredited: baseAmount, levelMultiplier: 1 };
    }

    try {
      const result = await this.economy.creditMoney({
        groupJid,
        userJid,
        amount: baseAmount,
        type: "GAME_REWARD",
        scaleByLevel: false,
        idempotencyKey,
        correlationId,
        note,
      });

      if (result) {
        return {
          amountCredited: result.amountCredited,
          levelMultiplier: result.levelMultiplier ?? 1,
        };
      }
      return { amountCredited: baseAmount, levelMultiplier: 1 };
    } catch (error: unknown) {
      if (error instanceof DuplicateOperationError) {
        return { amountCredited: 0n, levelMultiplier: 1 };
      }
      throw error;
    }
  }

  protected async recordGameSafe(
    groupJid: string,
    userJid: string,
    won: boolean,
    idempotencyKey: string,
    correlationId: string,
  ): Promise<boolean> {
    try {
      await this.economy.recordGameResult({
        groupJid,
        userJid,
        won,
        idempotencyKey,
        correlationId,
      });
      return true;
    } catch (error: unknown) {
      if (error instanceof DuplicateOperationError) return false;
      throw error;
    }
  }
}
