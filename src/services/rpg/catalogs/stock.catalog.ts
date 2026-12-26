import { toWibDateKey } from "../../../utils/wibDate";
import {
  EXCHANGE_BUY_FEE_BPS,
  EXCHANGE_SELL_TAX_BPS,
  getDynamicMarketSnapshot,
  type DynamicMarketConfig,
} from "../dynamicMarket.engine";
import { resolveDailyStockMultiplier, type MarketRegime } from "../market/marketRegime.helper";

export interface StockSpec {
  ticker: string;
  name: string;
  sector: string;
  baseLotPrice: bigint;
  volatility: number;
  seedOffset: number;
}

export const STOCK_CATALOG: readonly StockSpec[] = [
  {
    ticker: "BBCA",
    name: "Bank Central Tongkrongan",
    sector: "Perbankan",
    baseLotPrice: 1_000_000n,
    volatility: 0.14,
    seedOffset: 701,
  },
  {
    ticker: "BBRI",
    name: "Bank Rakyat Sultan",
    sector: "Perbankan",
    baseLotPrice: 580_000n,
    volatility: 0.17,
    seedOffset: 733,
  },
  {
    ticker: "TLKM",
    name: "Telkom Sinyal Hilang",
    sector: "Telekomunikasi",
    baseLotPrice: 420_000n,
    volatility: 0.19,
    seedOffset: 769,
  },
  {
    ticker: "ICBP",
    name: "Indomie Mie Instan",
    sector: "Konsumer",
    baseLotPrice: 1_150_000n,
    volatility: 0.12,
    seedOffset: 809,
  },
  {
    ticker: "ANTM",
    name: "Aneka Tambang Emas",
    sector: "Komoditas",
    baseLotPrice: 280_000n,
    volatility: 0.28,
    seedOffset: 853,
  },
  {
    ticker: "GOTO",
    name: "GoTo Ojol Semesta",
    sector: "Teknologi",
    baseLotPrice: 120_000n,
    volatility: 0.42,
    seedOffset: 887,
  },
  {
    ticker: "NGPI",
    name: "Kopi Kenangan Mantan",
    sector: "Kuliner",
    baseLotPrice: 350_000n,
    volatility: 0.3,
    seedOffset: 929,
  },
  {
    ticker: "MNJI",
    name: "MinjiBot Tech Tbk",
    sector: "AI & Bot",
    baseLotPrice: 2_500_000n,
    volatility: 0.35,
    seedOffset: 977,
  },
] as const;

export const STOCK_MAP = new Map<string, StockSpec>(
  STOCK_CATALOG.map((item) => [item.ticker, item]),
);

const STOCK_MIN_REFRESH_MS = 25 * 60 * 1000;
const STOCK_MAX_REFRESH_MS = 40 * 60 * 1000;
export const STOCK_MARKET_OPEN_HOUR_WIB = 6;
export const STOCK_MARKET_CLOSE_HOUR_WIB = 23;
export const STOCK_MARKET_HOURS_LABEL = "06:00 - 23:00 WIB";
export const MAX_STOCK_BUY_LOTS_PER_TX = 1_000;
export const MAX_STOCK_LOTS_PER_TICKER = 50_000;
export const MAX_STOCK_PORTFOLIO_VALUE = 2_000_000_000n; // Maks total nilai portofolio saham Rp 2 Miliar
export const STOCK_DIVIDEND_MIN_HOLD_MS = 24 * 60 * 60 * 1000;
export const STOCK_DIVIDEND_RATE_BPS = 300;
export const STOCK_DIVIDEND_MAX_DAYS = 7;
export const STOCK_DIVIDEND_CLAIM_COOLDOWN_MS = 30_000;

export interface StockMarketSessionStatus {
  isOpen: boolean;
  openTimeLabel: string;
  nextTransitionMs: number;
}

/**
 * Mengecek jam operasional Bursa Saham lokal (buka 06:00 - 23:00 WIB setiap hari).
 * Di luar jam tersebut (23:00 - 06:00 WIB), perdagangan saham libur dan harga bertahan di harga penutupan terakhir.
 */
export function resolveStockMarketSession(now: Date = new Date()): StockMarketSessionStatus {
  const nowMs = now.getTime();
  const wibKey = toWibDateKey(now);
  const openHourStr = String(STOCK_MARKET_OPEN_HOUR_WIB).padStart(2, "0");
  const closeHourStr = String(STOCK_MARKET_CLOSE_HOUR_WIB).padStart(2, "0");
  const todayOpenMs = new Date(`${wibKey}T${openHourStr}:00:00+07:00`).getTime();
  const todayCloseMs = new Date(`${wibKey}T${closeHourStr}:00:00+07:00`).getTime();

  if (nowMs >= todayOpenMs && nowMs < todayCloseMs) {
    return {
      isOpen: true,
      openTimeLabel: STOCK_MARKET_HOURS_LABEL,
      nextTransitionMs: Math.max(1_000, todayCloseMs - nowMs),
    };
  }

  const nextOpenMs = nowMs < todayOpenMs ? todayOpenMs : todayOpenMs + 24 * 60 * 60 * 1_000;
  return {
    isOpen: false,
    openTimeLabel: STOCK_MARKET_HOURS_LABEL,
    nextTransitionMs: Math.max(1_000, nextOpenMs - nowMs),
  };
}

const STOCK_MARKET_CONFIG: DynamicMarketConfig = {
  marketId: "stocks",
  minRefreshMs: STOCK_MIN_REFRESH_MS,
  maxRefreshMs: STOCK_MAX_REFRESH_MS,
  shockChance: 0.12,
  meanPullFactor: 0.02,
  assets: STOCK_CATALOG.map((s) => ({
    id: s.ticker,
    volatility: s.volatility,
    minMultiplier: 0.25,
    maxMultiplier: 2.2,
    targetMeanMultiplier: 1,
  })),
};

function computeStockPriceFromMultiplier(spec: StockSpec, multiplier: number): bigint {
  const safeMult = Math.max(0.25, Math.min(2.2, multiplier));
  const basisPoints = BigInt(Math.round(safeMult * 10_000));
  const rawPrice = (spec.baseLotPrice * basisPoints) / 10_000n;
  const rounded = ((rawPrice + 2_500n) / 5_000n) * 5_000n;
  const minimum = (spec.baseLotPrice + 3n) / 4n;
  const maximum = (spec.baseLotPrice * 22n) / 10n;
  return rounded < minimum ? minimum : rounded > maximum ? maximum : rounded;
}

export interface StockQuote {
  ticker: string;
  name: string;
  sector: string;
  lotPrice: bigint;
  previousLotPrice: bigint;
  changePercent: number;
  shocked?: "pump" | "crash" | null;
  regime?: MarketRegime;
  sectorNews?: number;
}

export interface StockMarketOverview {
  quotes: StockQuote[];
  session: StockMarketSessionStatus;
  nextRefreshMs: number;
  buyFeePercent: number;
  sellTaxPercent: number;
}

export function getStockMarketOverviewAt(now: Date = new Date()): StockMarketOverview {
  const session = resolveStockMarketSession(now);
  const snapshot = getDynamicMarketSnapshot(STOCK_MARKET_CONFIG, now.getTime(), session.isOpen);
  const quotes: StockQuote[] = STOCK_CATALOG.map((spec) => {
    const asset = snapshot.assets[spec.ticker];
    const market = resolveDailyStockMultiplier({
      symbol: spec.ticker,
      sector: spec.sector,
      volatility: spec.volatility,
      raw: asset?.multiplier ?? 1,
      previous: asset?.previousMultiplier ?? 1,
      nowMs: now.getTime(),
      isOpen: session.isOpen,
    });
    const roundedPrice = computeStockPriceFromMultiplier(spec, market.multiplier);
    const minPrice =
      (spec.baseLotPrice * BigInt(Math.ceil(market.opening * (1 - market.limit) * 10_000))) /
      10_000n;
    const maxPrice =
      (spec.baseLotPrice * BigInt(Math.floor(market.opening * (1 + market.limit) * 10_000))) /
      10_000n;
    const lotPrice =
      roundedPrice < minPrice ? minPrice : roundedPrice > maxPrice ? maxPrice : roundedPrice;
    const previousLotPrice = computeStockPriceFromMultiplier(spec, market.previous);
    const changePercent =
      previousLotPrice > 0n
        ? Number(((lotPrice - previousLotPrice) * 1000n) / previousLotPrice) / 10
        : 0;
    return {
      ticker: spec.ticker,
      name: spec.name,
      sector: spec.sector,
      lotPrice,
      previousLotPrice,
      changePercent,
      shocked: asset?.shocked ?? null,
      regime: market.regime,
      sectorNews: market.sectorNews,
    };
  });
  return {
    quotes,
    session,
    nextRefreshMs: snapshot.nextRefreshMs,
    buyFeePercent: EXCHANGE_BUY_FEE_BPS / 100,
    sellTaxPercent: EXCHANGE_SELL_TAX_BPS / 100,
  };
}

export function getStockQuotesAt(now: Date = new Date()): StockQuote[] {
  return getStockMarketOverviewAt(now).quotes;
}
