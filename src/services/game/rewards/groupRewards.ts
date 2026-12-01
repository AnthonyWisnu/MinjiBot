import { FAMILY100_REWARD, TICTACTOE_REWARD } from "../gameReward.constants";
import type { GameRewardResult } from "./rewardBase";
import { OtherRewards } from "./otherRewards";
import { isTicTacToeRewardSuppressed } from "./ticTacToeRewardGuard";

export class GroupRewards extends OtherRewards {


  // ---- Family100 ----

  async awardFamily100Answer(
    groupJid: string,
    userJid: string,
    roundId: string,
    normalizedAnswer: string,
    correlationId: string,
    currentUserPoints: number,
    currentUserXp: number,
  ): Promise<GameRewardResult & { capped: boolean }> {
    const cap = FAMILY100_REWARD;
    const remainingPoints = cap.CAP_POINTS - currentUserPoints;
    const remainingXp = cap.CAP_XP - currentUserXp;

    if (remainingPoints <= 0 && remainingXp <= 0) {
      return { points: 0, xp: 0, money: 0n, capped: true };
    }

    const awardPoints = Math.max(0, Math.min(cap.ANSWER_POINTS, remainingPoints));
    const awardXp = Math.max(0, Math.min(cap.ANSWER_XP, remainingXp));

    const key = `game:family100:${roundId}:${userJid}:answer:${normalizedAnswer}`;
    const reward = await this.awardWinBundle(groupJid, userJid, key, awardPoints, awardXp, cap.ANSWER_MONEY, correlationId, "family100-answer", `family100:${roundId}`, false);
    return { ...reward, capped: reward.capped ?? false };
  }

  async awardFamily100FinalBonus(
    groupJid: string,
    userJid: string,
    roundId: string,
    correlationId: string,
    currentUserPoints: number,
    currentUserXp: number,
  ): Promise<GameRewardResult & { capped: boolean }> {
    const cap = FAMILY100_REWARD;
    const remainingPoints = cap.CAP_POINTS - currentUserPoints;
    const remainingXp = cap.CAP_XP - currentUserXp;

    if (remainingPoints <= 0 && remainingXp <= 0) {
      return { points: 0, xp: 0, money: 0n, capped: true };
    }

    const awardPoints = Math.max(0, Math.min(cap.FINAL_BONUS_POINTS, remainingPoints));
    const awardXp = Math.max(0, Math.min(cap.FINAL_BONUS_XP, remainingXp));
    const key = `game:family100:${roundId}:${userJid}:final-bonus`;

    const reward = await this.awardWinBundle(groupJid, userJid, key, awardPoints, awardXp, cap.FINAL_BONUS_MONEY, correlationId, "family100-final", `family100:${roundId}`, false);
    return { ...reward, capped: reward.capped ?? false };
  }

  async recordFamily100GamePlayed(
    groupJid: string,
    userJid: string,
    roundId: string,
    correlationId: string,
  ): Promise<void> {
    const key = `game:family100:${roundId}:${userJid}:stat`;
    await this.recordGameSafe(groupJid, userJid, false, key, correlationId);
  }

  // ---- Tic Tac Toe PvP ----

  async awardTicTacToeWin(
    groupJid: string,
    userJid: string,
    roundId: string,
    correlationId: string,
  ): Promise<GameRewardResult> {
    if (isTicTacToeRewardSuppressed(roundId)) return { points: 0, xp: 0, money: 0n, capped: true };
    return this.awardWinBundle(
      groupJid,
      userJid,
      `game:tictactoe:${roundId}:${userJid}:win`,
      TICTACTOE_REWARD.WIN_POINTS,
      TICTACTOE_REWARD.WIN_XP,
      TICTACTOE_REWARD.WIN_MONEY,
      correlationId,
      "tictactoe-win",
    );
  }

  async awardTicTacToeLoss(
    groupJid: string,
    userJid: string,
    roundId: string,
    correlationId: string,
  ): Promise<GameRewardResult> {
    if (isTicTacToeRewardSuppressed(roundId)) {
      return { points: 0, xp: 0, money: 0n, capped: true };
    }
    const key = `game:tictactoe:${roundId}:${userJid}:loss`;
    if (this.economy.awardGameWinBundle) {
      const res = await this.awardWinBundle(
        groupJid,
        userJid,
        key,
        TICTACTOE_REWARD.LOSS_POINTS,
        TICTACTOE_REWARD.LOSS_XP,
        TICTACTOE_REWARD.LOSS_MONEY,
        correlationId,
        "tictactoe-loss",
        undefined,
        false,
      );
      await this.recordGameSafe(groupJid, userJid, false, `${key}:stat`, correlationId);
      return res;
    }
    await this.creditSafe(
      groupJid,
      userJid,
      TICTACTOE_REWARD.LOSS_POINTS,
      key,
      correlationId,
      "tictactoe-loss-points",
    );
    await this.creditXpSafe(
      groupJid,
      userJid,
      TICTACTOE_REWARD.LOSS_XP,
      `${key}:xp`,
      correlationId,
      "tictactoe-loss-xp",
    );
    const moneyRes = await this.creditMoneySafe(
      groupJid,
      userJid,
      TICTACTOE_REWARD.LOSS_MONEY,
      `${key}:money`,
      correlationId,
      "tictactoe-loss-money",
    );
    await this.recordGameSafe(groupJid, userJid, false, `${key}:stat`, correlationId);
    return {
      points: TICTACTOE_REWARD.LOSS_POINTS,
      xp: TICTACTOE_REWARD.LOSS_XP,
      money: moneyRes.amountCredited,
      levelMultiplier: moneyRes.levelMultiplier,
    };
  }

  async awardTicTacToeDraw(
    groupJid: string,
    userJid: string,
    roundId: string,
    correlationId: string,
  ): Promise<GameRewardResult> {
    if (isTicTacToeRewardSuppressed(roundId)) {
      return { points: 0, xp: 0, money: 0n, capped: true };
    }
    const key = `game:tictactoe:${roundId}:${userJid}:draw`;
    if (this.economy.awardGameWinBundle) {
      const res = await this.awardWinBundle(
        groupJid,
        userJid,
        key,
        TICTACTOE_REWARD.DRAW_POINTS,
        TICTACTOE_REWARD.DRAW_XP,
        TICTACTOE_REWARD.DRAW_MONEY,
        correlationId,
        "tictactoe-draw",
        undefined,
        false,
      );
      await this.recordGameSafe(groupJid, userJid, false, `${key}:stat`, correlationId);
      return res;
    }
    await this.creditSafe(
      groupJid,
      userJid,
      TICTACTOE_REWARD.DRAW_POINTS,
      key,
      correlationId,
      "tictactoe-draw-points",
    );
    await this.creditXpSafe(
      groupJid,
      userJid,
      TICTACTOE_REWARD.DRAW_XP,
      `${key}:xp`,
      correlationId,
      "tictactoe-draw-xp",
    );
    const moneyRes = await this.creditMoneySafe(
      groupJid,
      userJid,
      TICTACTOE_REWARD.DRAW_MONEY,
      `${key}:money`,
      correlationId,
      "tictactoe-draw-money",
    );
    await this.recordGameSafe(groupJid, userJid, false, `${key}:stat`, correlationId);
    return {
      points: TICTACTOE_REWARD.DRAW_POINTS,
      xp: TICTACTOE_REWARD.DRAW_XP,
      money: moneyRes.amountCredited,
      levelMultiplier: moneyRes.levelMultiplier,
    };
  }

  async recordTicTacToeTimeout(
    groupJid: string,
    userJid: string,
    roundId: string,
    correlationId: string,
  ): Promise<void> {
    const key = `game:tictactoe:${roundId}:${userJid}:timeout`;
    await this.recordGameSafe(groupJid, userJid, false, key, correlationId);
  }
}
