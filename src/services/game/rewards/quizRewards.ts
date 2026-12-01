import { KUIS_REWARD, MTK_REWARD, TEBAKKATA_REWARD, TEBAKEMOJI_REWARD, KATLA_REWARD, applyCluePointAdjustment, getKatlaWinReward } from "../gameReward.constants";
import { RewardBase, type GameRewardResult } from "./rewardBase";

export class QuizRewards extends RewardBase {


  // ---- Kuis (kuis) ----

  async awardKuisCorrect(
    groupJid: string,
    userJid: string,
    roundId: string,
    correlationId: string,
    cluesUsed = 0,
  ): Promise<GameRewardResult> {
    const points = applyCluePointAdjustment(KUIS_REWARD.CORRECT_POINTS, cluesUsed);
    return this.awardWinBundle(
      groupJid,
      userJid,
      `game:kuis:${roundId}:${userJid}:correct`,
      points,
      KUIS_REWARD.CORRECT_XP,
      KUIS_REWARD.CORRECT_MONEY,
      correlationId,
      "kuis-correct",
    );
  }

  async awardKuisWrongParticipation(
    groupJid: string,
    userJid: string,
    roundId: string,
    correlationId: string,
  ): Promise<boolean> {
    return this.creditXpSafe(
      groupJid,
      userJid,
      KUIS_REWARD.WRONG_XP,
      `game:kuis:${roundId}:${userJid}:wrong-xp`,
      correlationId,
      "kuis-wrong-xp",
    );
  }

  // ---- Matematika (mtk) ----

  async awardMtkCorrect(
    groupJid: string,
    userJid: string,
    roundId: string,
    correlationId: string,
  ): Promise<GameRewardResult> {
    return this.awardWinBundle(
      groupJid,
      userJid,
      `game:mtk:${roundId}:${userJid}:correct`,
      MTK_REWARD.CORRECT_POINTS,
      MTK_REWARD.CORRECT_XP,
      MTK_REWARD.CORRECT_MONEY,
      correlationId,
      "mtk-correct",
    );
  }

  async awardMtkWrongParticipation(
    groupJid: string,
    userJid: string,
    roundId: string,
    correlationId: string,
  ): Promise<boolean> {
    return this.creditXpSafe(
      groupJid,
      userJid,
      MTK_REWARD.WRONG_XP,
      `game:mtk:${roundId}:${userJid}:wrong-xp`,
      correlationId,
      "mtk-wrong-xp",
    );
  }

  // ---- Tebak Kata ----

  async awardTebakKataCorrect(
    groupJid: string,
    userJid: string,
    roundId: string,
    correlationId: string,
    cluesUsed = 0,
  ): Promise<GameRewardResult> {
    const points = applyCluePointAdjustment(TEBAKKATA_REWARD.CORRECT_POINTS, cluesUsed);
    return this.awardWinBundle(
      groupJid,
      userJid,
      `game:tebakkata:${roundId}:${userJid}:correct`,
      points,
      TEBAKKATA_REWARD.CORRECT_XP,
      TEBAKKATA_REWARD.CORRECT_MONEY,
      correlationId,
      "tebakkata-correct",
    );
  }

  async awardTebakKataSurrender(
    groupJid: string,
    userJid: string,
    roundId: string,
    correlationId: string,
  ): Promise<boolean> {
    return this.creditXpSafe(
      groupJid,
      userJid,
      TEBAKKATA_REWARD.SURRENDER_XP,
      `game:tebakkata:${roundId}:${userJid}:surrender-xp`,
      correlationId,
      "tebakkata-surrender-xp",
    );
  }

  // ---- Tebak Emoji ----

  async awardTebakEmojiCorrect(
    groupJid: string,
    userJid: string,
    roundId: string,
    correlationId: string,
    cluesUsed = 0,
  ): Promise<GameRewardResult> {
    const points = applyCluePointAdjustment(TEBAKEMOJI_REWARD.CORRECT_POINTS, cluesUsed);
    return this.awardWinBundle(
      groupJid,
      userJid,
      `game:tebakemoji:${roundId}:${userJid}:correct`,
      points,
      TEBAKEMOJI_REWARD.CORRECT_XP,
      TEBAKEMOJI_REWARD.CORRECT_MONEY,
      correlationId,
      "tebakemoji-correct",
    );
  }

  async awardTebakEmojiSurrender(
    groupJid: string,
    userJid: string,
    roundId: string,
    correlationId: string,
  ): Promise<boolean> {
    return this.creditXpSafe(
      groupJid,
      userJid,
      TEBAKEMOJI_REWARD.SURRENDER_XP,
      `game:tebakemoji:${roundId}:${userJid}:surrender-xp`,
      correlationId,
      "tebakemoji-surrender-xp",
    );
  }

  // ---- Katla (5-7 huruf acak) ----

  async awardKatlaWin(
    groupJid: string,
    userJid: string,
    roundId: string,
    attemptCount: number,
    correlationId: string,
    cluesUsed = 0,
  ): Promise<GameRewardResult> {
    const base = getKatlaWinReward(attemptCount);
    const points = applyCluePointAdjustment(base.points, cluesUsed);
    return this.awardWinBundle(
      groupJid,
      userJid,
      `game:katla:${roundId}:${userJid}:win`,
      points,
      base.xp,
      base.money,
      correlationId,
      "katla-win",
    );
  }

  async awardKatlaParticipation(
    groupJid: string,
    userJid: string,
    roundId: string,
    correlationId: string,
  ): Promise<boolean> {
    const key = `game:katla:${roundId}:${userJid}:participant`;
    const awarded = await this.creditXpSafe(
      groupJid,
      userJid,
      KATLA_REWARD.PARTICIPANT_XP,
      key,
      correlationId,
      "katla-participant-xp",
    );
    await this.recordGameSafe(groupJid, userJid, false, `${key}:stat`, correlationId);
    return awarded;
  }
}
