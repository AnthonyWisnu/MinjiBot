export const EXCHANGE_MONEY_PER_POINT = 10_000n;

export const DAILY_TRANSFER_OUT_BASE = 30_000_000n;

export const DAILY_TRANSFER_OUT_PER_LEVEL = 1_000_000n;

export const TRANSFER_MIN_MESSAGES = 50;

export const TRANSFER_BASE_FEE_PCT = 5n;

export const TRANSFER_REPEAT_2_FEE_PCT = 15n;

export const TRANSFER_REPEAT_3_PLUS_FEE_PCT = 25n;

export const TRANSFER_OUT_COOLDOWN_MS = 10 * 60 * 1000;

export const TRANSFER_WEEKLY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export const TRANSFER_PROGRESSIVE_TAX_WINDOW_MS = 24 * 60 * 60 * 1000;

export const TRANSFER_PAIR_COOLDOWN_MS = 60 * 60 * 1000;

export function getDailyTransferOutCap(level: number): bigint {
  if (level >= 250) return 50_000_000n;
  if (level >= 150) return 25_000_000n;
  if (level >= 75) return 10_000_000n;
  if (level >= 30) return 2_000_000n;
  return level >= 15 ? 500_000n : 0n;
}

export function getWeeklyTransferInCap(level: number): bigint {
  if (level >= 250) return 25_000_000n;
  if (level >= 150) return 10_000_000n;
  if (level >= 75) return 5_000_000n;
  if (level >= 30) return 3_000_000n;
  return level >= 15 ? 1_000_000n : 0n;
}

export interface BankTransferResult {
  amount: bigint;
  moneyBalance: bigint;
  bankBalance: bigint;
}
