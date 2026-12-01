import { AppUserError } from "../../../errors/appUserError";
import { formatRemainingDuration } from "../../../utils/currency";
import { toWibDateKey } from "../../../utils/wibDate";
import { getRemainingCooldownMs, withUpdatedCooldown, type MemberRpgState } from "../rpgState";

export const STOCK_ORDER_COOLDOWN_MS = 3 * 60 * 1000;
export const STOCK_DAILY_BUY_LIMIT = 1_500;

export function assertStockOrderAvailable(state: MemberRpgState, nowMs: number): void {
  const remaining = getRemainingCooldownMs(state, "stock_order", STOCK_ORDER_COOLDOWN_MS, nowMs);
  if (remaining > 0) throw new AppUserError(`Pesanan saham berikutnya tersedia dalam ${formatRemainingDuration(remaining)}.`);
}

export function updateDailyBuyOrder(
  state: MemberRpgState,
  orderKey: string,
  quotaPrefix: string,
  dailyLimit: number,
  unitLabel: string,
  nowMs: number,
  assetKey?: string,
  purchasedQty = 0,
): MemberRpgState {
  let next = withUpdatedCooldown(state, orderKey, nowMs);
  if (!assetKey || purchasedQty <= 0) return next;
  const dateKey = Number(toWibDateKey(new Date(nowMs)).replace(/-/g, ""));
  const dayKey = `${quotaPrefix}_day_${assetKey}`;
  const countKey = `${quotaPrefix}_count_${assetKey}`;
  const current = next.cooldowns[dayKey] === dateKey ? (next.cooldowns[countKey] ?? 0) : 0;
  if (current + purchasedQty > dailyLimit) {
    throw new AppUserError(
      `Batas pembelian ${assetKey} adalah ${dailyLimit.toLocaleString("id-ID")} ${unitLabel} per hari WIB.`,
    );
  }
  next = {
    ...next,
    cooldowns: { ...next.cooldowns, [dayKey]: dateKey, [countKey]: current + purchasedQty },
  };
  return next;
}

export function updateStockOrder(
  state: MemberRpgState,
  nowMs: number,
  ticker?: string,
  purchasedLots = 0,
): MemberRpgState {
  return updateDailyBuyOrder(
    state,
    "stock_order",
    "stock_buy",
    STOCK_DAILY_BUY_LIMIT,
    "lot",
    nowMs,
    ticker,
    purchasedLots,
  );
}

export const SHOCK_LIQUIDITY_SPREAD_BPS = 250n;

export function stockOrderSlippage(
  gross: bigint,
  _lotsOrUnits?: number,
  shockedSide?: "buy_crash" | "sell_pump" | null,
): bigint {
  let bps = 0n;
  if (gross > 10_000_000n) {
    const extraSteps = (gross - 10_000_000n) / 10_000_000n;
    const rawBps = 20n + extraSteps * 20n;
    bps += rawBps > 300n ? 300n : rawBps;
  }
  if (shockedSide === "buy_crash" || shockedSide === "sell_pump") {
    bps += SHOCK_LIQUIDITY_SPREAD_BPS;
  }
  return bps > 0n ? (gross * bps) / 10_000n : 0n;
}
