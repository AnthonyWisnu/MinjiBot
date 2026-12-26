export const EXCHANGE_BUY_FEE_BPS = 100;

export const EXCHANGE_SELL_TAX_BPS = 100;

export const EXCHANGE_SCALP_MEDIUM_TAX_BPS = 100;

export const EXCHANGE_SCALP_SHORT_TAX_BPS = 100;

export const EXCHANGE_CAPITAL_GAIN_TAX_BPS = 0;

export const EXCHANGE_SCALP_SHORT_MS = 0;

export const EXCHANGE_SCALP_MEDIUM_MS = 0;

export const COMMODITY_MARKET_TAX_BPS = 100;

export type SellTaxTier = "scalp_short" | "scalp_medium" | "normal";

export function computeMarketFee(grossAmount: bigint, bps: number): bigint {
  if (grossAmount <= 0n || bps <= 0) return 0n;
  return (grossAmount * BigInt(Math.floor(bps))) / 10_000n;
}

/** Memecah biaya transaksi 1% menjadi 0,5% pajak Kas Negara dan 0,5% biaya bursa (burn). */
export function splitMarketFee(totalFee: bigint): { treasuryTax: bigint; brokerFee: bigint } {
  if (totalFee <= 0n) return { treasuryTax: 0n, brokerFee: 0n };
  const treasuryTax = totalFee / 2n;
  return {
    treasuryTax,
    brokerFee: totalFee - treasuryTax,
  };
}

export function computeWeightedBuyTimestamp(
  prevQty: number,
  prevBoughtAtMs: number | undefined,
  addedQty: number,
  nowMs: number,
  legacyAnchorAgeMs = 24 * 60 * 60 * 1000,
): number {
  const safeAdded = Math.max(1, Math.floor(addedQty));
  const safePrev = Math.max(0, Math.floor(prevQty));
  if (safePrev <= 0) {
    return nowMs;
  }
  const effectivePrevTs =
    prevBoughtAtMs && prevBoughtAtMs > 0
      ? Math.min(nowMs, Math.floor(prevBoughtAtMs))
      : Math.max(1, nowMs - legacyAnchorAgeMs);
  return Math.floor((safePrev * effectivePrevTs + safeAdded * nowMs) / (safePrev + safeAdded));
}

export function resolveTieredSellTaxBps(
  boughtAtMs: number | undefined,
  nowMs: number,
): { sellTaxBps: number; tierLabel: SellTaxTier; heldMs: number } {
  const heldMs = boughtAtMs && boughtAtMs > 0 ? Math.max(0, nowMs - boughtAtMs) : 0;
  return {
    sellTaxBps: EXCHANGE_SELL_TAX_BPS,
    tierLabel: "normal",
    heldMs,
  };
}

export interface MarketSellSettlement {
  sellTaxBps: number;
  tierLabel: SellTaxTier;
  heldMs: number;
  exchangeFee: bigint;
  brokerFee: bigint;
  treasuryTax: bigint;
  capitalGainTax: bigint;
  totalFee: bigint;
  netProceeds: bigint;
  realizedPnl: bigint | null;
}

export function calculateMarketSellSettlement(input: {
  grossProceeds: bigint;
  avgUnitCost: bigint;
  quantity: number;
  boughtAtMs?: number;
  nowMs: number;
}): MarketSellSettlement {
  const { sellTaxBps, tierLabel, heldMs } = resolveTieredSellTaxBps(input.boughtAtMs, input.nowMs);
  const exchangeFee = computeMarketFee(input.grossProceeds, sellTaxBps);
  const { brokerFee, treasuryTax } = splitMarketFee(exchangeFee);
  const afterExchange = input.grossProceeds > exchangeFee ? input.grossProceeds - exchangeFee : 0n;

  const hasCostBasis = input.avgUnitCost > 0n;
  const costBasis = hasCostBasis ? input.avgUnitCost * BigInt(input.quantity) : 0n;
  const capitalGainTax = 0n;
  const totalFee = exchangeFee;
  const netProceeds = afterExchange;
  const realizedPnl = hasCostBasis ? netProceeds - costBasis : null;

  return {
    sellTaxBps,
    tierLabel,
    heldMs,
    exchangeFee,
    brokerFee,
    treasuryTax,
    capitalGainTax,
    totalFee,
    netProceeds,
    realizedPnl,
  };
}

export function formatSellTaxTierLabel(
  sellTaxBps = EXCHANGE_SELL_TAX_BPS,
  _tierLabel?: SellTaxTier,
): string {
  const pctText = (sellTaxBps / 100).toLocaleString("id-ID");
  return `${pctText}% Flat`;
}
