import type { SellTaxTier } from "../dynamicMarket.engine";

export interface CryptoQuote {
  symbol: string;
  name: string;
  price: bigint;
  previousPrice: bigint;
  changePercent: number;
  shocked?: "pump" | "crash" | null;
}

export interface CryptoMarketOverview {
  quotes: CryptoQuote[];
  nextRefreshMs: number;
  buyFeePercent: number;
  sellTaxPercent: number;
}

export interface CryptoTradeResult {
  action: "buy" | "sell";
  symbol: string;
  coinName: string;
  units: number;
  unitPrice: bigint;
  grossMoney: bigint;
  feeAmount: bigint;
  exchangeFee?: bigint;
  capitalGainTax?: bigint;
  sellTaxBps?: number;
  sellTaxTier?: SellTaxTier;
  realizedPnl?: bigint | null;
  totalMoney: bigint;
  newHolding: number;
  currentMoney: bigint;
}

export interface CryptoPortfolioItem {
  symbol: string;
  name: string;
  units: number;
  unitPrice: bigint;
  marketValue: bigint;
  changePercent: number;
}

export interface CryptoPortfolioSummary {
  items: CryptoPortfolioItem[];
  totalValue: bigint;
  moneyBalance: bigint;
}
