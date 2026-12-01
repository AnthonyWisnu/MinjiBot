export const EXCHANGE_MONEY_PER_POINT = 10_000n;

export const DAILY_TRANSFER_OUT_BASE = 30_000_000n;

export const DAILY_TRANSFER_OUT_PER_LEVEL = 1_000_000n;

export function getDailyTransferOutCap(level: number): bigint {
  if (level >= 250) return 50_000_000n;
  if (level >= 150) return 25_000_000n;
  if (level >= 75) return 10_000_000n;
  if (level >= 30) return 2_000_000n;
  return level >= 15 ? 500_000n : 0n;
}

export interface BankTransferResult {
  amount: bigint;
  moneyBalance: bigint;
  bankBalance: bigint;
}
