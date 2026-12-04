import { PointsExchange } from "./wallet/pointsExchange";

export {
  EXCHANGE_MONEY_PER_POINT,
  DAILY_TRANSFER_OUT_BASE,
  DAILY_TRANSFER_OUT_PER_LEVEL,
  TRANSFER_MIN_MESSAGES,
  TRANSFER_BASE_FEE_PCT,
  TRANSFER_REPEAT_2_FEE_PCT,
  TRANSFER_REPEAT_3_PLUS_FEE_PCT,
  TRANSFER_OUT_COOLDOWN_MS,
  TRANSFER_PAIR_COOLDOWN_MS,
  TRANSFER_PROGRESSIVE_TAX_WINDOW_MS,
  TRANSFER_WEEKLY_WINDOW_MS,
  getDailyTransferOutCap,
  getWeeklyTransferInCap,
} from "./wallet/wallet.constants";
export type { BankTransferResult } from "./wallet/wallet.constants";
export type { MoneyGiftOptions, MoneyGiftResult, MoneyToPointsResult } from "./wallet/wallet.types";

export class WalletBankService extends PointsExchange {}

export const walletBankService = new WalletBankService();
