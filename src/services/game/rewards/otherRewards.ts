import { CAKLONTONG_REWARD, BOM_REWARD, TEBAKANGKA_REWARD, applyCluePointAdjustment, getBomSafeStepReward, getTebakangkaReward } from "../gameReward.constants";
import type { GameRewardResult } from "./rewardBase";
import { QuizRewards } from "./quizRewards";

export class OtherRewards extends QuizRewards {


  // ---- Cak Lontong ----

  async awardCakLontongCorrect(
    groupJid: string,
    userJid: string,
    roundId: string,
    correlationId: string,
    cluesUsed = 0,
  ): Promise<GameRewardResult> {
    const points = applyCluePointAdjustment(CAKLONTONG_REWARD.CORRECT_POINTS, cluesUsed);
    return this.awardWinBundle(
      groupJid,
      userJid,
      `game:caklontong:${roundId}:${userJid}:correct`,
      points,
      CAKLONTONG_REWARD.CORRECT_XP,
      CAKLONTONG_REWARD.CORRECT_MONEY,
      correlationId,
      "caklontong-correct",
    );
  }

  async awardCakLontongSurrender(
    groupJid: string,
    userJid: string,
    roundId: string,
    correlationId: string,
  ): Promise<boolean> {
    return this.creditXpSafe(
      groupJid,
      userJid,
      CAKLONTONG_REWARD.SURRENDER_XP,
      `game:caklontong:${roundId}:${userJid}:surrender-xp`,
      correlationId,
      "caklontong-surrender-xp",
    );
  }

  // ---- Tebak Bom (9 papan, 1 bom, 0 minus poin) ----

  async awardBomSafeStep(
    groupJid: string,
    userJid: string,
    roundId: string,
    cellNumber: number,
    step: number,
    correlationId: string,
  ): Promise<GameRewardResult> {
    const { points, xp, money } = getBomSafeStepReward(step);
    const key = `game:bom:${roundId}:${userJid}:cell:${String(cellNumber)}`;
    return this.awardWinBundle(groupJid, userJid, key, points, xp, money, correlationId, "bom-safe", `bom:${roundId}`, false);
  }

  async awardBomCleanSweepBonus(
    groupJid: string,
    userJid: string,
    roundId: string,
    correlationId: string,
  ): Promise<GameRewardResult> {
    return this.awardWinBundle(
      groupJid,
      userJid,
      `game:bom:${roundId}:${userJid}:clean-sweep`,
      BOM_REWARD.CLEAN_SWEEP_BONUS_POINTS,
      BOM_REWARD.CLEAN_SWEEP_BONUS_XP,
      BOM_REWARD.CLEAN_SWEEP_BONUS_MONEY,
      correlationId,
      "bom-clean-sweep",
      `bom:${roundId}`,
    );
  }

  /**
   * Kena bom TIDAK mengurangi saldo poin pemain sama sekali (0 penalti minus),
   * hanya mencatat permainan dan memberi +5 XP hiburan.
   */
  async recordBomHit(
    groupJid: string,
    userJid: string,
    roundId: string,
    correlationId: string,
  ): Promise<boolean> {
    const key = `game:bom:${roundId}:${userJid}:bomb-hit`;
    const awarded = await this.creditXpSafe(
      groupJid,
      userJid,
      BOM_REWARD.BOMB_CONSOLATION_XP,
      key,
      correlationId,
      "bom-hit-consolation-xp",
    );
    await this.recordGameSafe(groupJid, userJid, false, `${key}:stat`, correlationId);
    return awarded;
  }

  // ---- Tebak Angka ----

  async awardTebakAngkaCorrect(
    groupJid: string,
    userJid: string,
    roundId: string,
    attempts: number,
    correlationId: string,
    cluesUsed = 0,
  ): Promise<GameRewardResult> {
    const base = getTebakangkaReward(attempts);
    const points = applyCluePointAdjustment(base.points, cluesUsed);
    return this.awardWinBundle(
      groupJid,
      userJid,
      `game:tebakangka:${roundId}:${userJid}:correct`,
      points,
      base.xp,
      base.money,
      correlationId,
      "tebakangka-correct",
    );
  }

  async awardTebakAngkaFail(
    groupJid: string,
    userJid: string,
    roundId: string,
    correlationId: string,
  ): Promise<boolean> {
    const key = `game:tebakangka:${roundId}:${userJid}:fail-xp`;
    const awarded = await this.creditXpSafe(
      groupJid,
      userJid,
      TEBAKANGKA_REWARD.FAIL_XP,
      key,
      correlationId,
      "tebakangka-fail-xp",
    );
    await this.recordGameSafe(groupJid, userJid, false, `${key}:stat`, correlationId);
    return awarded;
  }
}
