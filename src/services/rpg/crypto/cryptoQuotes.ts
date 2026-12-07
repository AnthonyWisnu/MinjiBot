import type { CryptoMarketOverview } from "./crypto.types";
import { getCachedOrReferenceCryptoOverview } from "./cryptoLiveFeed";

export function getCryptoMarketOverviewAt(now: Date = new Date()): CryptoMarketOverview {
  return getCachedOrReferenceCryptoOverview(now);
}

export function computeCryptoPriceMapAt(now: Date = new Date()): Map<string, bigint> {
  const overview = getCryptoMarketOverviewAt(now);
  const prices = new Map<string, bigint>();
  for (const quote of overview.quotes) {
    prices.set(quote.symbol, quote.price);
  }
  return prices;
}

export function computeCryptoMicroPriceMapAt(now: Date = new Date()): Map<string, bigint> {
  const overview = getCryptoMarketOverviewAt(now);
  const prices = new Map<string, bigint>();
  for (const quote of overview.quotes) {
    prices.set(quote.symbol, quote.priceMicroIdr);
  }
  return prices;
}
