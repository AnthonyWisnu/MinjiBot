import { CRYPTO_FLAT_FEE_BPS } from "./crypto.constants";

export interface CryptoQuote {
  symbol: string;
  name: string;
  price: bigint;
  priceMicroIdr: bigint;
  askPriceMicroIdr?: bigint;
  bidPriceMicroIdr?: bigint;
  previousPrice: bigint;
  previousPriceMicroIdr: bigint;
  changePercent: number;
  shocked?: "pump" | "crash" | null;
}

export type CryptoPriceSource = "indodax" | "coingecko" | "cache" | "reference";

export interface CryptoMarketOverview {
  quotes: CryptoQuote[];
  nextRefreshMs: number;
  source: CryptoPriceSource;
  fetchedAtMs: number;
  buyFeePercent: number;
  sellTaxPercent: number;
}

export const CRYPTO_FEE_PERCENT_DISPLAY = Number(CRYPTO_FLAT_FEE_BPS) / 100;

export interface CryptoTradeResult {
  action: "buy" | "sell";
  symbol: string;
  coinName: string;
  units: number;
  unitsMicro: bigint;
  unitPrice: bigint;
  unitPriceMicroIdr: bigint;
  grossMoney: bigint;
  feeAmount: bigint;
  brokerFee?: bigint;
  treasuryTax?: bigint;
  exchangeFee?: bigint;
  capitalGainTax?: bigint;
  sellTaxBps?: number;
  realizedPnl?: bigint | null;
  totalMoney: bigint;
  newHolding: number;
  newHoldingMicro: bigint;
  currentMoney: bigint;
}

export interface CryptoPortfolioItem {
  symbol: string;
  name: string;
  units: number;
  unitsMicro: bigint;
  matureUnitsMicro: bigint;
  lockedUnitsMicro: bigint;
  nextUnlockInMs: number;
  unitPrice: bigint;
  unitPriceMicroIdr: bigint;
  marketValue: bigint;
  changePercent: number;
}

export interface CryptoPortfolioSummary {
  items: CryptoPortfolioItem[];
  totalValue: bigint;
  moneyBalance: bigint;
  source?: CryptoPriceSource;
}
