import { getDynamicMarketSnapshot, type DynamicMarketConfig } from "../dynamicMarket.engine";
import { COMMODITY_MIN_REFRESH_MS, COMMODITY_MAX_REFRESH_MS } from "./raid.constants";
import { FARM_CROP_CATALOG } from "./raid.catalog";
import type { CommodityQuote } from "./raid.types";

export const COMMODITY_MARKET_CONFIG: DynamicMarketConfig = {
  marketId: "commodity",
  minRefreshMs: COMMODITY_MIN_REFRESH_MS,
  maxRefreshMs: COMMODITY_MAX_REFRESH_MS,
  shockChance: 0.12,
  assets: FARM_CROP_CATALOG.map((crop) => ({
    id: crop.id,
    volatility: 0.24,
    minMultiplier: 0.75,
    maxMultiplier: 1.55,
    targetMeanMultiplier: 1.08,
  })),
};

export function getCommodityMarketQuotesAt(nowMs: number = Date.now()): {
  quotes: CommodityQuote[];
  nextRefreshMs: number;
} {
  const snapshot = getDynamicMarketSnapshot(COMMODITY_MARKET_CONFIG, nowMs);

  const quotes: CommodityQuote[] = FARM_CROP_CATALOG.map((crop) => {
    const asset = snapshot.assets[crop.id];
    const curFactor = asset?.multiplier ?? 1;
    const prevFactor = asset?.previousMultiplier ?? 1;
    const price = (crop.baseMarketPrice * BigInt(Math.round(curFactor * 100))) / 100n;
    const changePercent =
      prevFactor > 0 ? Math.round(((curFactor - prevFactor) / prevFactor) * 100) : 0;
    const trend: CommodityQuote["trend"] =
      changePercent > 2 ? "NAIK" : changePercent < -2 ? "TURUN" : "STABIL";
    return { crop, price, changePercent, trend };
  });

  return { quotes, nextRefreshMs: snapshot.nextRefreshMs };
}
