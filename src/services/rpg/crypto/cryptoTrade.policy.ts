import { AppUserError } from "../../../errors/appUserError";
import { formatRemainingDuration } from "../../../utils/currency";
import { calculateMarketSellSettlement, type SellTaxTier } from "../dynamicMarket.engine";
import { normalizeStockBatches, stockHoldingFromBatches } from "../market/stockFifo.helper";
import { updateDailyBuyOrder } from "../market/stockMarket.service";
import { getRemainingCooldownMs, type CryptoHoldingMeta, type MemberRpgState, type StockHoldingState } from "../rpgState";
import { CRYPTO_DAILY_BUY_LIMIT, CRYPTO_ORDER_COOLDOWN_MS } from "./crypto.constants";

export function assertCryptoOrderAvailable(state: MemberRpgState, nowMs: number): void {
  const remaining = getRemainingCooldownMs(state, "crypto_order", CRYPTO_ORDER_COOLDOWN_MS, nowMs);
  if (remaining > 0) throw new AppUserError(`Pesanan kripto berikutnya tersedia dalam ${formatRemainingDuration(remaining)}.`);
}

export function updateCryptoBuyOrder(
  state: MemberRpgState,
  nowMs: number,
  symbol?: string,
  purchasedUnits = 0,
): MemberRpgState {
  return updateDailyBuyOrder(
    state,
    "crypto_order",
    "crypto_buy",
    CRYPTO_DAILY_BUY_LIMIT,
    "unit",
    nowMs,
    symbol,
    purchasedUnits,
  );
}

export function asCryptoHolding(
  quantity: number, meta: CryptoHoldingMeta | undefined, fallbackPrice: bigint,
): StockHoldingState {
  return {
    lots: quantity,
    avgPrice: meta?.avgPrice ?? fallbackPrice.toString(),
    ...(meta?.boughtAt ? { boughtAt: meta.boughtAt } : {}),
    ...(meta?.batches ? { batches: meta.batches } : {}),
  };
}

export function settleCryptoBatches(input: {
  holding: StockHoldingState; units: number; grossProceeds: bigint; nowMs: number; fallbackBoughtAtMs: number;
}): {
  remaining: StockHoldingState | null; exchangeFee: bigint; capitalGainTax: bigint;
  totalFee: bigint; netProceeds: bigint; realizedPnl: bigint | null; sellTaxBps: number; tierLabel: SellTaxTier;
} {
  const batches = normalizeStockBatches(input.holding, input.fallbackBoughtAtMs);
  let left = input.units;
  let grossLeft = input.grossProceeds;
  let exchangeFee = 0n;
  let capitalGainTax = 0n;
  let pnl = 0n;
  let hasCostBasis = true;
  let highestTier: SellTaxTier = "normal";
  const remaining = [];
  for (const batch of batches) {
    if (left <= 0) { remaining.push(batch); continue; }
    const quantity = Math.min(left, batch.qty);
    const gross = quantity === left ? grossLeft : input.grossProceeds * BigInt(quantity) / BigInt(input.units);
    grossLeft -= gross;
    left -= quantity;
    const settlement = calculateMarketSellSettlement({
      grossProceeds: gross, avgUnitCost: BigInt(batch.price), quantity,
      boughtAtMs: batch.boughtAtMs, nowMs: input.nowMs,
    });
    exchangeFee += settlement.exchangeFee;
    capitalGainTax += settlement.capitalGainTax;
    if (settlement.realizedPnl === null) hasCostBasis = false;
    else pnl += settlement.realizedPnl;
    if (settlement.tierLabel === "scalp_short" ||
        (settlement.tierLabel === "scalp_medium" && highestTier === "normal")) highestTier = settlement.tierLabel;
    if (quantity < batch.qty) remaining.push({ ...batch, qty: batch.qty - quantity });
  }
  if (left > 0) throw new AppUserError("Jumlah unit kripto tidak mencukupi.");
  const totalFee = exchangeFee + capitalGainTax;
  return {
    remaining: remaining.length ? stockHoldingFromBatches(remaining) : null,
    exchangeFee, capitalGainTax, totalFee,
    netProceeds: input.grossProceeds - totalFee,
    realizedPnl: hasCostBasis ? pnl : null,
    sellTaxBps: input.grossProceeds > 0n ? Number(exchangeFee * 10_000n / input.grossProceeds) : 0,
    tierLabel: highestTier,
  };
}
