import { AppUserError } from "../../../errors/appUserError";
import {
  calculateMarketSellSettlement,
  computeMarketFee,
  splitMarketFee,
  type MarketSellSettlement,
  type SellTaxTier,
} from "./marketFees";
import type { StockHoldingState, StockLotState } from "../state/rpgState.types";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const WIB_OFFSET_MS = 7 * HOUR_MS;
export const STOCK_SETTLEMENT_ACTIVE_MS = 0;
export const STOCK_DIVIDEND_HOLD_MS = DAY_MS;
export const DEFAULT_STOCK_DIVIDEND_MAX_DAYS = 7;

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
    if (
      !Number.isSafeInteger(batch.qty) ||
      (batch.qty as number) <= 0 ||
      !Number.isSafeInteger(batch.boughtAtMs) ||
      (batch.boughtAtMs as number) <= 0 ||
      !Number.isSafeInteger(batch.boughtActiveMs) ||
      batch.boughtActiveMs !== activeMarketTime(batch.boughtAtMs as number) ||
      typeof batch.price !== "string" ||
      !/^\d+$/.test(batch.price)
    )
      return undefined;
    const divCursorMs =
      typeof batch.divCursorMs === "number" &&
      Number.isSafeInteger(batch.divCursorMs) &&
      batch.divCursorMs > 0
        ? batch.divCursorMs
        : undefined;
    batches.push({
      qty: batch.qty as number,
      boughtAtMs: batch.boughtAtMs as number,
      boughtActiveMs: batch.boughtActiveMs,
      ...(divCursorMs !== undefined ? { divCursorMs } : {}),
      price: batch.price,
    });
  }
  if (batches.reduce((sum, batch) => sum + batch.qty, 0) !== expectedLots) return undefined;
  return batches;
}

export function normalizeStockBatches(
  holding: StockHoldingState,
  fallbackBoughtAtMs: number,
): StockLotState[] {
  const batches = holding.batches ?? [];
  if (batches.length > 0 && batches.reduce((sum, batch) => sum + batch.qty, 0) === holding.lots) {
    return batches.map((batch) => ({ ...batch }));
  }
  const boughtAtMs =
    holding.boughtAt && holding.boughtAt > 0 ? holding.boughtAt : fallbackBoughtAtMs;
  return [
    {
      qty: holding.lots,
      boughtAtMs,
      boughtActiveMs: activeMarketTime(boughtAtMs),
      divCursorMs: boughtAtMs,
      price: holding.avgPrice,
    },
  ];
}

export function appendStockBatch(
  holding: StockHoldingState | undefined,
  quantity: number,
  unitCost: bigint,
  nowMs: number,
  fallbackBoughtAtMs: number,
): StockHoldingState {
  const batches = holding ? normalizeStockBatches(holding, fallbackBoughtAtMs) : [];
  batches.push({
    qty: quantity,
    boughtAtMs: nowMs,
    boughtActiveMs: activeMarketTime(nowMs),
    divCursorMs: nowMs,
    price: unitCost.toString(),
  });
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
  _nowMs: number,
  fallbackBoughtAtMs: number,
): { remaining: StockHoldingState | null; costBasis: bigint; soldBatches: StockLotState[] } {
  const batches = normalizeStockBatches(holding, fallbackBoughtAtMs);
  let needed = quantity;
  let costBasis = 0n;
  const soldBatches: StockLotState[] = [];
  const remaining: StockLotState[] = [];
  for (const batch of batches) {
    if (needed <= 0) {
      remaining.push(batch);
      continue;
    }
    const taken = Math.min(needed, batch.qty);
    needed -= taken;
    costBasis += BigInt(batch.price) * BigInt(taken);
    soldBatches.push({ ...batch, qty: taken });
    if (taken < batch.qty) remaining.push({ ...batch, qty: batch.qty - taken });
  }
  if (needed > 0) throw new AppUserError("Jumlah lot saham tidak mencukupi.");
  return {
    remaining: remaining.length ? stockHoldingFromBatches(remaining) : null,
    costBasis,
    soldBatches,
  };
}

export function consumeAllSettledStockBatches(
  holding: StockHoldingState,
  _nowMs: number,
  fallbackBoughtAtMs: number,
): {
  soldLots: number;
  remaining: StockHoldingState | null;
  costBasis: bigint;
  soldBatches: StockLotState[];
} {
  const batches = normalizeStockBatches(holding, fallbackBoughtAtMs);
  let soldLots = 0;
  let costBasis = 0n;
  const soldBatches: StockLotState[] = [];
  for (const batch of batches) {
    soldLots += batch.qty;
    costBasis += BigInt(batch.price) * BigInt(batch.qty);
    soldBatches.push({ ...batch });
  }
  if (soldLots <= 0) {
    throw new AppUserError("Tidak ada lot saham yang dapat dijual.");
  }
  return {
    soldLots,
    remaining: null,
    costBasis,
    soldBatches,
  };
}

export function settleConsumedStockBatches(input: {
  soldBatches: readonly StockLotState[];
  soldLots: number;
  grossProceeds: bigint;
  nowMs: number;
}): MarketSellSettlement {
  let grossLeft = input.grossProceeds;
  let exchangeFee = 0n;
  let capitalGainTax = 0n;
  let pnl = 0n;
  let hasCostBasis = true;
  let highestTier: SellTaxTier = "normal";
  let minHeldMs = Number.MAX_SAFE_INTEGER;

  for (let i = 0; i < input.soldBatches.length; i += 1) {
    const batch = input.soldBatches[i];
    if (!batch) continue;
    const isLast = i === input.soldBatches.length - 1;
    const sliceGross = isLast
      ? grossLeft
      : (input.grossProceeds * BigInt(batch.qty)) / BigInt(input.soldLots);
    grossLeft -= sliceGross;
    const settlement = calculateMarketSellSettlement({
      grossProceeds: sliceGross,
      avgUnitCost: BigInt(batch.price),
      quantity: batch.qty,
      boughtAtMs: batch.boughtAtMs,
      nowMs: input.nowMs,
    });
    exchangeFee += settlement.exchangeFee;
    capitalGainTax += settlement.capitalGainTax;
    if (settlement.realizedPnl === null) hasCostBasis = false;
    else pnl += settlement.realizedPnl;
    minHeldMs = Math.min(minHeldMs, settlement.heldMs);
    if (
      settlement.tierLabel === "scalp_short" ||
      (settlement.tierLabel === "scalp_medium" && highestTier === "normal")
    ) {
      highestTier = settlement.tierLabel;
    }
  }

  const totalFee = exchangeFee + capitalGainTax;
  const { brokerFee, treasuryTax } = splitMarketFee(exchangeFee);
  return {
    sellTaxBps:
      input.grossProceeds > 0n ? Number((exchangeFee * 10_000n) / input.grossProceeds) : 0,
    tierLabel: highestTier,
    heldMs: Number.isFinite(minHeldMs) && minHeldMs < Number.MAX_SAFE_INTEGER ? minHeldMs : 0,
    exchangeFee,
    brokerFee,
    treasuryTax,
    capitalGainTax,
    totalFee,
    netProceeds: input.grossProceeds > totalFee ? input.grossProceeds - totalFee : 0n,
    realizedPnl: hasCostBasis ? pnl : null,
  };
}

function resolveBatchDividendAnchor(batch: StockLotState, fallbackDividendAtMs: number): number {
  if (batch.divCursorMs && batch.divCursorMs > 0) {
    return batch.divCursorMs;
  }
  return Math.max(batch.boughtAtMs, fallbackDividendAtMs);
}

export interface BatchDividendAccrualResult {
  eligibleLots: number;
  maxDaysAccrued: number;
  eligibleBaseValue: bigint;
  grossDividend: bigint;
  minWaitMs: number;
  updatedHolding: StockHoldingState;
}

/**
 * Menghitung tabungan dividen multi-hari per batch FIFO (maks 7 hari, basis baseLotPrice)
 * dan memajukan divCursorMs hanya pada batch yang sudah matang >= 24 jam.
 */
export function accrueStockBatchDividends(input: {
  holding: StockHoldingState;
  baseLotPrice: bigint;
  rateBps: number;
  nowMs: number;
  fallbackBoughtAtMs: number;
  fallbackDividendAtMs: number;
  maxDays?: number;
}): BatchDividendAccrualResult {
  const maxDays = Math.max(1, input.maxDays ?? DEFAULT_STOCK_DIVIDEND_MAX_DAYS);
  const batches = normalizeStockBatches(input.holding, input.fallbackBoughtAtMs);
  let eligibleLots = 0;
  let maxDaysAccrued = 0;
  let eligibleBaseValue = 0n;
  let grossDividend = 0n;
  let minWaitMs = Number.POSITIVE_INFINITY;
  const updatedBatches: StockLotState[] = [];

  for (const batch of batches) {
    const anchor = resolveBatchDividendAnchor(batch, input.fallbackDividendAtMs);
    const elapsedMs = Math.max(0, input.nowMs - anchor);
    const days = Math.min(maxDays, Math.floor(elapsedMs / STOCK_DIVIDEND_HOLD_MS));
    if (days >= 1) {
      const batchBaseVal = input.baseLotPrice * BigInt(batch.qty);
      const dailyDiv = computeMarketFee(batchBaseVal, input.rateBps);
      eligibleLots += batch.qty;
      eligibleBaseValue += batchBaseVal;
      grossDividend += dailyDiv * BigInt(days);
      if (days > maxDaysAccrued) maxDaysAccrued = days;

      const nextCursor =
        elapsedMs >= maxDays * STOCK_DIVIDEND_HOLD_MS
          ? input.nowMs
          : anchor + days * STOCK_DIVIDEND_HOLD_MS;
      updatedBatches.push({ ...batch, divCursorMs: nextCursor });
    } else {
      const waitMs = Math.max(1_000, STOCK_DIVIDEND_HOLD_MS - elapsedMs);
      if (waitMs < minWaitMs) minWaitMs = waitMs;
      updatedBatches.push({ ...batch, divCursorMs: anchor });
    }
  }

  return {
    eligibleLots,
    maxDaysAccrued,
    eligibleBaseValue,
    grossDividend,
    minWaitMs,
    updatedHolding: stockHoldingFromBatches(updatedBatches),
  };
}

/** Menghitung dividen matang (>= 1 hari, maks 7 hari) pada batch yang baru dijual untuk auto-cair. */
export function computeSoldBatchesMaturedDividends(input: {
  soldBatches: readonly StockLotState[];
  baseLotPrice: bigint;
  rateBps: number;
  nowMs: number;
  fallbackDividendAtMs: number;
  maxDays?: number;
}): { maturedLots: number; maxDays: number; grossDividend: bigint } {
  const maxDays = Math.max(1, input.maxDays ?? DEFAULT_STOCK_DIVIDEND_MAX_DAYS);
  let maturedLots = 0;
  let maxDaysAccrued = 0;
  let grossDividend = 0n;

  for (const batch of input.soldBatches) {
    const anchor = resolveBatchDividendAnchor(batch, input.fallbackDividendAtMs);
    const elapsedMs = Math.max(0, input.nowMs - anchor);
    const days = Math.min(maxDays, Math.floor(elapsedMs / STOCK_DIVIDEND_HOLD_MS));
    if (days >= 1) {
      const batchBaseVal = input.baseLotPrice * BigInt(batch.qty);
      const dailyDiv = computeMarketFee(batchBaseVal, input.rateBps);
      maturedLots += batch.qty;
      grossDividend += dailyDiv * BigInt(days);
      if (days > maxDaysAccrued) maxDaysAccrued = days;
    }
  }

  return { maturedLots, maxDays: maxDaysAccrued, grossDividend };
}

export function dividendEligibleLots(
  holding: StockHoldingState,
  nowMs: number,
  fallbackBoughtAtMs: number,
  fallbackDividendAtMs = 0,
): number {
  return normalizeStockBatches(holding, fallbackBoughtAtMs)
    .filter((batch) => nowMs - resolveBatchDividendAnchor(batch, fallbackDividendAtMs) >= STOCK_DIVIDEND_HOLD_MS)
    .reduce((sum, batch) => sum + batch.qty, 0);
}
