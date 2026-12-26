import type { MemberRank } from "../../member/rank.service";
import type { SellTaxTier } from "../dynamicMarket.engine";
import type { AchievementSpec, DailyQuestSpec, GachaCardSpec, PropertySpec, StockQuote } from "../rpgExpansionCatalog";

export interface DailyQuestItemStatus {
  spec: DailyQuestSpec;
  completed: boolean;
  claimed: boolean;
}

export interface DailyQuestOverview {
  dateKey: string;
  items: DailyQuestItemStatus[];
  claimableCount: number;
}

export interface ClaimDailyQuestsResult {
  dateKey: string;
  claimedQuests: DailyQuestSpec[];
  totalMoney: bigint;
  totalLimit: number;
  totalXp: number;
  currentMoney: bigint;
  currentLimit: number;
}

export interface AchievementsOverview {
  unlocked: AchievementSpec[];
  newlyUnlocked: AchievementSpec[];
  locked: AchievementSpec[];
  bonusMoney: bigint;
  bonusLimit: number;
  bonusXp: number;
}

export interface PropertyOverviewItem {
  spec: PropertySpec;
  owned: number;
  hourlyIncome: bigint;
}

export interface PropertyOverview {
  items: PropertyOverviewItem[];
  totalOwned: number;
  totalHourlyIncome: bigint;
  pendingHarvest: bigint;
  elapsedMs: number;
  moneyBalance: bigint;
}

export interface PropertyTradeResult {
  action: "buy" | "sell";
  spec: PropertySpec;
  quantity: number;
  totalMoney: bigint;
  autoHarvested: bigint;
  ownedAfter: number;
  currentMoney: bigint;
}

export interface PropertyHarvestResult {
  grossMoney: bigint;
  operationalTax: bigint;
  harvestedMoney: bigint;
  autoWealthTaxPaid: bigint;
  elapsedMs: number;
  totalOwned: number;
  currentMoney: bigint;
}

export interface SalaryClaimResult {
  dateKey: string;
  rank: MemberRank;
  money: bigint;
  autoWealthTaxPaid: bigint;
  limit: number;
  xp: number;
  currentMoney: bigint;
  currentLimit: number;
}

export interface DepositoInfo {
  active: boolean;
  principal: bigint;
  depositedAt: number;
  daysHeld: number;
  ratePercent: number;
  accruedInterest: bigint;
  earlyPenalty: bigint;
  totalWithdrawValue: bigint;
  moneyBalance: bigint;
}

export interface DepositoOpenResult {
  principal: bigint;
  ratePercent: number;
  currentMoney: bigint;
}

export interface DepositoWithdrawResult {
  principal: bigint;
  daysHeld: number;
  interest: bigint;
  earlyPenalty: bigint;
  totalReceived: bigint;
  currentMoney: bigint;
}

export interface StockTradeResult {
  action: "buy" | "sell";
  quote: StockQuote;
  lots: number;
  grossMoney: bigint;
  feeAmount: bigint;
  brokerFee?: bigint;
  treasuryTax?: bigint;
  exchangeFee?: bigint;
  capitalGainTax?: bigint;
  sellTaxBps?: number;
  sellTaxTier?: SellTaxTier;
  autoDividendGross?: bigint;
  autoDividendTax?: bigint;
  autoDividendNet?: bigint;
  autoDividendDays?: number;
  totalMoney: bigint;
  remainingLots: number;
  avgPrice: bigint;
  realizedPnl?: bigint;
  currentMoney: bigint;
}

export interface ClaimStockDividendResult {
  eligibleTickers: {
    ticker: string;
    lots: number;
    days: number;
    marketValue: bigint;
    dividend: bigint;
  }[];
  ineligibleTickers: string[];
  eligibleMarketValue: bigint;
  grossDividend: bigint;
  dividendMoney: bigint;
  dividendTax: bigint;
  maxDaysClaimed: number;
  autoWealthTaxPaid: bigint;
  currentMoney: bigint;
}

export interface PortfolioStockEntry {
  ticker: string;
  name: string;
  lots: number;
  avgPrice: bigint;
  currentPrice: bigint;
  marketValue: bigint;
  pnl: bigint;
  pnlPercent: number;
  pendingDividendGross?: bigint;
  pendingDividendDays?: number;
}

export interface FullPortfolioOverview {
  moneyBalance: bigint;
  bankBalance: bigint;
  depositoValue: bigint;
  stocks: PortfolioStockEntry[];
  totalStocksValue: bigint;
  totalCryptoValue: bigint;
  totalPropertyValue: bigint;
  totalPropertyOwned: number;
  startupValuation?: bigint;
  inventoryValue?: bigint;
  loanDebt?: bigint;
  pendingWealthTax?: bigint;
  grossAssets?: bigint;
  uniqueCards: number;
  totalCardCopies: number;
  netWorth: bigint;
}

export interface GachaPullResult {
  card: GachaCardSpec;
  isNew: boolean;
  ownedCopies: number;
  cost: bigint;
  cashback: bigint;
  xpAwarded: number;
  uniqueOwned: number;
  totalCatalog: number;
  currentMoney: bigint;
}

export interface GachaPullBatchItem {
  card: GachaCardSpec;
  isNew: boolean;
  ownedCopies: number;
  cashback: bigint;
}

export interface GachaPullBatchResult {
  pulls: GachaPullBatchItem[];
  featuredPull: GachaPullBatchItem;
  count: number;
  totalCost: bigint;
  totalCashback: bigint;
  netDelta: bigint;
  xpAwarded: number;
  uniqueOwned: number;
  totalCatalog: number;
  currentMoney: bigint;
}

export interface CardCollectionOverview {
  uniqueOwned: number;
  totalCatalog: number;
  totalCopies: number;
  totalPower: number;
  entries: { card: GachaCardSpec; count: number }[];
  albumUniqueOwned?: number;
  albumTotalCopies?: number;
  albumEntries?: { card: GachaCardSpec; count: number }[];
}

export interface TradeItemResult {
  itemType: "item" | "crate" | "card";
  itemLabel: string;
  quantity: number;
  senderRemaining: number;
  recipientTotal: number;
}

export interface RedeemCodeSummary {
  code: string;
  rewardLimit: number;
  rewardMoney: bigint;
  maxClaims: number;
  claimsUsed: number;
}

export interface RedeemResult {
  code: string;
  rewardLimit: number;
  rewardMoney: bigint;
  rewardPoints: number;
  claimsUsed: number;
  maxClaims: number;
  currentLimit: number;
  currentMoney: bigint;
}
