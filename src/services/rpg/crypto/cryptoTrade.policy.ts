import { AppUserError } from "../../../errors/appUserError";
import { formatRemainingDuration } from "../../../utils/currency";
import {
  getRemainingCooldownMs,
  withUpdatedCooldown,
  type CryptoHoldingMeta,
  type MemberRpgState,
  type StockHoldingState,
} from "../rpgState";
import { CRYPTO_ORDER_COOLDOWN_MS } from "./crypto.constants";
import { getCryptoHoldingMicroUnits, settleCryptoSaleBatches } from "./cryptoFifo.helper";
import { microUnitsToDisplayNumber } from "./cryptoUnits.helper";

export function assertCryptoOrderAvailable(state: MemberRpgState, nowMs: number): void {
  const remaining = getRemainingCooldownMs(state, "crypto_order", CRYPTO_ORDER_COOLDOWN_MS, nowMs);
  if (remaining > 0) {
    throw new AppUserError(
      `Pesanan kripto berikutnya tersedia dalam ${formatRemainingDuration(remaining)}.`,
    );
  }
}

export function updateCryptoOrderCooldown(state: MemberRpgState, nowMs: number): MemberRpgState {
  return withUpdatedCooldown(state, "crypto_order", nowMs);
}

export function asCryptoHolding(
  quantity: number,
  meta: CryptoHoldingMeta | undefined,
  fallbackPrice: bigint,
): StockHoldingState {
  const microUnits = getCryptoHoldingMicroUnits(quantity, meta);
  return {
    lots: microUnitsToDisplayNumber(microUnits),
    avgPrice: meta?.avgPrice ?? fallbackPrice.toString(),
    ...(meta?.boughtAt ? { boughtAt: meta.boughtAt } : {}),
    ...(meta?.batches ? { batches: meta.batches } : {}),
  };
}

export { settleCryptoSaleBatches };
