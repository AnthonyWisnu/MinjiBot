import { PointsExchange } from "./wallet/pointsExchange";

export { EXCHANGE_MONEY_PER_POINT, DAILY_TRANSFER_OUT_BASE, DAILY_TRANSFER_OUT_PER_LEVEL, getDailyTransferOutCap } from "./wallet/wallet.constants";
export type { BankTransferResult } from "./wallet/wallet.constants";
export type { MoneyGiftOptions, MoneyGiftResult, MoneyToPointsResult } from "./wallet/wallet.types";

export class WalletBankService extends PointsExchange {}

export const walletBankService = new WalletBankService();
