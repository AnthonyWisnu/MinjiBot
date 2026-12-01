/**
 * Reward table untuk semua game yang menggunakan persistent member economy.
 * Nilai ini adalah sumber kebenaran tunggal. Jangan duplikasi di game.service.ts.
 *
 * Hadiah permainan menggunakan skala Season dan tidak dikalikan level pemain.
 */

export const KUIS_REWARD = {
  CORRECT_POINTS: 5,
  CORRECT_XP: 25,
  CORRECT_MONEY: 7_000n,
  WRONG_XP: 5,
} as const;

export const MTK_REWARD = {
  CORRECT_POINTS: 3,
  CORRECT_XP: 15,
  CORRECT_MONEY: 3_000n,
  WRONG_XP: 5,
} as const;

export const TEBAKKATA_REWARD = {
  CORRECT_POINTS: 5,
  CORRECT_XP: 25,
  CORRECT_MONEY: 6_000n,
  SURRENDER_XP: 10,
} as const;

export const TEBAKEMOJI_REWARD = {
  CORRECT_POINTS: 4,
  CORRECT_XP: 20,
  CORRECT_MONEY: 5_000n,
  SURRENDER_XP: 10,
} as const;

export const TEBAKANGKA_REWARD = {
  BAND_1_3: { POINTS: 8, XP: 40, MONEY: 10_000n },
  BAND_4_7: { POINTS: 6, XP: 30, MONEY: 7_000n },
  BAND_8_PLUS: { POINTS: 4, XP: 20, MONEY: 4_000n },
  FAIL_XP: 10,
} as const;

export const FAMILY100_REWARD = {
  ANSWER_POINTS: 3,
  ANSWER_XP: 15,
  ANSWER_MONEY: 3_000n,
  FINAL_BONUS_POINTS: 5,
  FINAL_BONUS_XP: 20,
  FINAL_BONUS_MONEY: 4_000n,
  CAP_POINTS: 8,
  CAP_XP: 40,
} as const;

export const KATLA_REWARD = {
  WIN_1_3_POINTS: 8,
  WIN_1_3_XP: 40,
  WIN_1_3_MONEY: 10_000n,
  WIN_4_6_POINTS: 6,
  WIN_4_6_XP: 30,
  WIN_4_6_MONEY: 7_000n,
  PARTICIPANT_XP: 10,
} as const;

export const CAKLONTONG_REWARD = {
  CORRECT_POINTS: 6,
  CORRECT_XP: 30,
  CORRECT_MONEY: 8_000n,
  SURRENDER_XP: 8,
} as const;

export const BOM_REWARD = {
  STEP_1_3_POINTS: 5,
  STEP_1_3_XP: 15,
  STEP_1_3_MONEY: 1_000n,
  STEP_4_6_POINTS: 8,
  STEP_4_6_XP: 25,
  STEP_4_6_MONEY: 2_000n,
  STEP_7_8_POINTS: 12,
  STEP_7_8_XP: 35,
  STEP_7_8_MONEY: 3_000n,
  CLEAN_SWEEP_BONUS_POINTS: 15,
  CLEAN_SWEEP_BONUS_XP: 50,
  CLEAN_SWEEP_BONUS_MONEY: 5_000n,
  BOMB_CONSOLATION_XP: 5,
} as const;

export const TICTACTOE_REWARD = {
  WIN_POINTS: 25,
  WIN_XP: 100,
  WIN_MONEY: 20_000n,
  LOSS_POINTS: 5,
  LOSS_XP: 25,
  LOSS_MONEY: 0n,
  DRAW_POINTS: 10,
  DRAW_XP: 50,
  DRAW_MONEY: 5_000n,
} as const;

export const SLOT_CONFIG = {
  BET_POINTS: 5,
  MATCH_TWO_POINTS: 10,
  MATCH_TWO_XP: 5,
  MATCH_TWO_MONEY: 120_000n,
  JACKPOT_POINTS: 30,
  JACKPOT_XP: 15,
  JACKPOT_MONEY: 450_000n,
  SUPER_JACKPOT_POINTS: 50,
  SUPER_JACKPOT_XP: 25,
  SUPER_JACKPOT_MONEY: 1_200_000n,
  LOSS_XP: 2,
} as const;

export function getTebakangkaReward(attempts: number): {
  points: number;
  xp: number;
  money: bigint;
} {
  if (attempts <= 3) {
    return {
      points: TEBAKANGKA_REWARD.BAND_1_3.POINTS,
      xp: TEBAKANGKA_REWARD.BAND_1_3.XP,
      money: TEBAKANGKA_REWARD.BAND_1_3.MONEY,
    };
  }
  if (attempts <= 7) {
    return {
      points: TEBAKANGKA_REWARD.BAND_4_7.POINTS,
      xp: TEBAKANGKA_REWARD.BAND_4_7.XP,
      money: TEBAKANGKA_REWARD.BAND_4_7.MONEY,
    };
  }
  return {
    points: TEBAKANGKA_REWARD.BAND_8_PLUS.POINTS,
    xp: TEBAKANGKA_REWARD.BAND_8_PLUS.XP,
    money: TEBAKANGKA_REWARD.BAND_8_PLUS.MONEY,
  };
}

export function getKatlaWinReward(attemptCount: number): {
  points: number;
  xp: number;
  money: bigint;
} {
  if (attemptCount <= 3) {
    return {
      points: KATLA_REWARD.WIN_1_3_POINTS,
      xp: KATLA_REWARD.WIN_1_3_XP,
      money: KATLA_REWARD.WIN_1_3_MONEY,
    };
  }
  return {
    points: KATLA_REWARD.WIN_4_6_POINTS,
    xp: KATLA_REWARD.WIN_4_6_XP,
    money: KATLA_REWARD.WIN_4_6_MONEY,
  };
}

export function getBomSafeStepReward(step: number): {
  points: number;
  xp: number;
  money: bigint;
} {
  if (step <= 3) {
    return {
      points: BOM_REWARD.STEP_1_3_POINTS,
      xp: BOM_REWARD.STEP_1_3_XP,
      money: BOM_REWARD.STEP_1_3_MONEY,
    };
  }
  if (step <= 6) {
    return {
      points: BOM_REWARD.STEP_4_6_POINTS,
      xp: BOM_REWARD.STEP_4_6_XP,
      money: BOM_REWARD.STEP_4_6_MONEY,
    };
  }
  return {
    points: BOM_REWARD.STEP_7_8_POINTS,
    xp: BOM_REWARD.STEP_7_8_XP,
    money: BOM_REWARD.STEP_7_8_MONEY,
  };
}

export function applyCluePointAdjustment(basePoints: number, cluesUsed: number): number {
  if (cluesUsed <= 0) return basePoints;
  return Math.max(2, basePoints - cluesUsed * 2);
}
