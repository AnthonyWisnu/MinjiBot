import { RedeemCodes } from "./expansion/redeemCodes";

export { MAX_GACHA_CARD_BATCH } from "./expansion/expansion.constants";
export type { DailyQuestItemStatus, DailyQuestOverview, ClaimDailyQuestsResult, AchievementsOverview, PropertyOverviewItem, PropertyOverview, PropertyTradeResult, PropertyHarvestResult, SalaryClaimResult, DepositoInfo, DepositoOpenResult, DepositoWithdrawResult, StockTradeResult, ClaimStockDividendResult, PortfolioStockEntry, FullPortfolioOverview, GachaPullResult, GachaPullBatchItem, GachaPullBatchResult, CardCollectionOverview, TradeItemResult, RedeemCodeSummary, RedeemResult } from "./expansion/expansion.types";

export class RpgExpansionService extends RedeemCodes {}

export const rpgExpansionService = new RpgExpansionService();
