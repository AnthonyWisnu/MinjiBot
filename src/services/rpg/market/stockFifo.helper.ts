import { AppUserError } from "../../../errors/appUserError";
import type { StockHoldingState, StockLotState } from "../state/rpgState.types";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const WIB_OFFSET_MS = 7 * HOUR_MS;
export const STOCK_SETTLEMENT_ACTIVE_MS = 2 * HOUR_MS;
export const STOCK_DIVIDEND_HOLD_MS = 7 * DAY_MS;

export function activeMarketTime(nowMs: number): number {
  const shifted = nowMs + WIB_OFFSET_MS;
  const day = Math.floor(shifted / DAY_MS);
  const timeOfDay = shifted - day * DAY_MS;
  return day * 17 * HOUR_MS + Math.max(0, Math.min(17 * HOUR_MS, timeOfDay - 6 * HOUR_MS));
}

export function parseStockBatches(raw: unknown, expectedLots: number): StockLotState[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const batches: StockLotState[] = [];
  for (const value of raw) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
    const batch = value as Record<string, unknown>;
    if (!Number.isSafeInteger(batch.qty) || (batch.qty as number) <= 0 ||
        !Number.isSafeInteger(batch.boughtAtMs) || (batch.boughtAtMs as number) <= 0 ||
        !Number.isSafeInteger(batch.boughtActiveMs) ||
        batch.boughtActiveMs !== activeMarketTime(batch.boughtAtMs as number) ||
        typeof batch.price !== "string" || !/^\d+$/.test(batch.price)) return undefined;
    batches.push({
      qty: batch.qty as number, boughtAtMs: batch.boughtAtMs as number,
      boughtActiveMs: batch.boughtActiveMs, price: batch.price,
    });
  }
  if (batches.reduce((sum, batch) => sum + batch.qty, 0) !== expectedLots) return undefined;
  return batches;
}

export function normalizeStockBatches(holding: StockHoldingState, fallbackBoughtAtMs: number): StockLotState[] {
  const batches = holding.batches ?? [];
  if (batches.length > 0 && batches.reduce((sum, batch) => sum + batch.qty, 0) === holding.lots) {
    return batches.map((batch) => ({ ...batch }));
  }
  const boughtAtMs = holding.boughtAt && holding.boughtAt > 0 ? holding.boughtAt : fallbackBoughtAtMs;
  return [{ qty: holding.lots, boughtAtMs, boughtActiveMs: activeMarketTime(boughtAtMs), price: holding.avgPrice }];
}

export function appendStockBatch(
  holding: StockHoldingState | undefined,
  quantity: number,
  unitCost: bigint,
  nowMs: number,
  fallbackBoughtAtMs: number,
): StockHoldingState {
  const batches = holding ? normalizeStockBatches(holding, fallbackBoughtAtMs) : [];
  batches.push({ qty: quantity, boughtAtMs: nowMs, boughtActiveMs: activeMarketTime(nowMs), price: unitCost.toString() });
  return stockHoldingFromBatches(batches);
}

export function stockHoldingFromBatches(batches: StockLotState[]): StockHoldingState {
  const lots = batches.reduce((sum, batch) => sum + batch.qty, 0);
  const cost = batches.reduce((sum, batch) => sum + BigInt(batch.price) * BigInt(batch.qty), 0n);
  return {
    lots,
    avgPrice: lots > 0 ? (cost / BigInt(lots)).toString() : "0",
    ...(batches[0] ? { boughtAt: batches[0].boughtAtMs } : {}),
    batches: batches.map((batch) => ({ ...batch })),
  };
}

export function consumeSettledStockBatches(
  holding: StockHoldingState,
  quantity: number,
  nowMs: number,
  fallbackBoughtAtMs: number,
): { remaining: StockHoldingState | null; costBasis: bigint } {
  const batches = normalizeStockBatches(holding, fallbackBoughtAtMs);
  let needed = quantity;
  let costBasis = 0n;
  const remaining: StockLotState[] = [];
  const nowActive = activeMarketTime(nowMs);
  for (const batch of batches) {
    if (needed <= 0) { remaining.push(batch); continue; }
    if (nowActive - batch.boughtActiveMs < STOCK_SETTLEMENT_ACTIVE_MS) {
      throw new AppUserError("Lot saham belum melewati penyelesaian dua jam bursa aktif.");
    }
    const taken = Math.min(needed, batch.qty);
    needed -= taken;
    costBasis += BigInt(batch.price) * BigInt(taken);
    if (taken < batch.qty) remaining.push({ ...batch, qty: batch.qty - taken });
  }
  if (needed > 0) throw new AppUserError("Jumlah lot saham tidak mencukupi.");
  return { remaining: remaining.length ? stockHoldingFromBatches(remaining) : null, costBasis };
}

export function consumeAllSettledStockBatches(
  holding: StockHoldingState,
  nowMs: number,
  fallbackBoughtAtMs: number,
): { soldLots: number; remaining: StockHoldingState | null; costBasis: bigint } {
  const batches = normalizeStockBatches(holding, fallbackBoughtAtMs);
  let soldLots = 0;
  let costBasis = 0n;
  const unsettled: StockLotState[] = [];
  const nowActive = activeMarketTime(nowMs);
  for (const batch of batches) {
    if (nowActive - batch.boughtActiveMs >= STOCK_SETTLEMENT_ACTIVE_MS) {
      soldLots += batch.qty;
      costBasis += BigInt(batch.price) * BigInt(batch.qty);
    } else {
      unsettled.push(batch);
    }
  }
  if (soldLots <= 0) {
    throw new AppUserError("Lot saham belum melewati penyelesaian dua jam bursa aktif.");
  }
  return {
    soldLots,
    remaining: unsettled.length > 0 ? stockHoldingFromBatches(unsettled) : null,
    costBasis,
  };
}

export function dividendEligibleLots(holding: StockHoldingState, nowMs: number, fallbackBoughtAtMs: number): number {
  return normalizeStockBatches(holding, fallbackBoughtAtMs)
    .filter((batch) => nowMs - batch.boughtAtMs >= STOCK_DIVIDEND_HOLD_MS)
    .reduce((sum, batch) => sum + batch.qty, 0);
}
