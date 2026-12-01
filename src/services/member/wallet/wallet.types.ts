export interface MoneyGiftResult {
  amount: bigint;
  receivedAmount: bigint;
  tax: bigint;
  senderMoneyBalance: bigint;
  targetMoneyBalance: bigint;
}

export interface MoneyGiftOptions {
  recipientIsMember?: boolean;
  senderAltJids?: readonly string[];
}

export interface MoneyToPointsResult {
  pointsGained: number;
  moneySpent: bigint;
  moneyBalance: bigint;
  pointsBalance: number;
}
