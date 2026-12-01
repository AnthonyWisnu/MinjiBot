import {
  EXCHANGE_BUY_FEE_BPS,
  EXCHANGE_SELL_TAX_BPS,
  getDynamicMarketSnapshot,
  type DynamicMarketConfig,
} from "../dynamicMarket.engine";
import { CRYPTO_MIN_REFRESH_MS, CRYPTO_MAX_REFRESH_MS, CRYPTO_COINS, type CryptoCoinSpec } from "./crypto.constants";
import type { CryptoQuote, CryptoMarketOverview } from "./crypto.types";

export const CRYPTO_MARKET_CONFIG: DynamicMarketConfig = {
  marketId: "crypto",
  minRefreshMs: CRYPTO_MIN_REFRESH_MS,
  maxRefreshMs: CRYPTO_MAX_REFRESH_MS,
  shockChance: 0.12,
  meanPullFactor: 0.02,
  assets: CRYPTO_COINS.map((c) => ({
    id: c.symbol,
    volatility: c.volatility,
    minMultiplier: 0.15,
    maxMultiplier: 2.40,
    targetMeanMultiplier: 1,
  })),
};

export function computeCoinPriceFromMultiplier(spec: CryptoCoinSpec, multiplier: number): bigint {
  const safeMult = Math.max(0.15, Math.min(2.4, multiplier));
  const basisPoints = BigInt(Math.round(safeMult * 10_000));
  const rawPrice = (spec.basePrice * basisPoints) / 10_000n;
  // Bulatkan ke kelipatan Rp 10.000 agar harga kripto rapi
  const rounded = ((rawPrice + 5_000n) / 10_000n) * 10_000n;
  return rounded < 10_000n ? 10_000n : rounded;
}

export function getCryptoMarketOverviewAt(now: Date = new Date()): CryptoMarketOverview {
  const snapshot = getDynamicMarketSnapshot(CRYPTO_MARKET_CONFIG, now.getTime());
  const quotes: CryptoQuote[] = CRYPTO_COINS.map((spec) => {
    const asset = snapshot.assets[spec.symbol];
    const price = computeCoinPriceFromMultiplier(spec, asset?.multiplier ?? 1);
    const previousPrice = computeCoinPriceFromMultiplier(
      spec,
      asset?.previousMultiplier ?? 1,
    );
    const changePercent =
      previousPrice > 0n
        ? Number(((price - previousPrice) * 1000n) / previousPrice) / 10
        : 0;
    return {
      symbol: spec.symbol,
      name: spec.name,
      price,
      previousPrice,
      changePercent,
      shocked: asset?.shocked ?? null,
    };
  });
  return {
    quotes,
    nextRefreshMs: snapshot.nextRefreshMs,
    buyFeePercent: EXCHANGE_BUY_FEE_BPS / 100,
    sellTaxPercent: EXCHANGE_SELL_TAX_BPS / 100,
  };
}

export function computeCryptoPriceMapAt(now: Date = new Date()): Map<string, bigint> {
  const overview = getCryptoMarketOverviewAt(now);
  const prices = new Map<string, bigint>();
  for (const quote of overview.quotes) {
    prices.set(quote.symbol, quote.price);
  }
  return prices;
}
