import { AppUserError } from "../../../errors/appUserError";
import { activeMarketTime } from "../market/stockFifo.helper";
import type { CryptoHoldingMeta, StockLotState } from "../state/rpgState.types";
import { CRYPTO_FLAT_FEE_BPS, CRYPTO_HOLD_LOCK_MS, CRYPTO_MICRO_UNITS } from "./crypto.constants";
import {
  computeMicroUnitsValueIdr,
  formatCryptoUnits,
  microUnitsToDisplayNumber,
  parseDecimalToMicroUnits,
} from "./cryptoUnits.helper";

export interface CryptoBatchMaturitySummary {
  totalMicro: bigint;
  matureMicro: bigint;
  lockedMicro: bigint;
  nextUnlockInMs: number;
}

export interface CryptoSaleSettlement {
  soldMicro: bigint;
  remainingMicro: bigint;
  remainingMeta: CryptoHoldingMeta | null;
  grossProceeds: bigint;
  exchangeFee: bigint;
  capitalGainTax: bigint;
  totalFee: bigint;
  netProceeds: bigint;
  realizedPnl: bigint;
  sellTaxBps: number;
}

/** Mengambil jumlah micro-units (10^-8) akurat dari state/meta kripto. */
export function getCryptoHoldingMicroUnits(units: number, meta?: CryptoHoldingMeta): bigint {
  if (meta?.microUnits && /^\d+$/.test(meta.microUnits)) return BigInt(meta.microUnits);
  return parseDecimalToMicroUnits(units) ?? 0n;
}

/** Mem-parsing daftar batch FIFO kripto dari JSON state dengan dukungan micro-units 10^-8. */
export function parseCryptoBatches(raw: unknown): StockLotState[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const batches: StockLotState[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return undefined;
    const rec = item as Record<string, unknown>;
    if (
      typeof rec.boughtAtMs !== "number" ||
      !Number.isFinite(rec.boughtAtMs) ||
      rec.boughtAtMs <= 0 ||
      typeof rec.price !== "string" ||
      !/^\d+$/.test(rec.price)
    ) {
      return undefined;
    }

    let qtyMicro: bigint | null = null;
    if (typeof rec.qtyMicro === "string" && /^\d+$/.test(rec.qtyMicro)) {
      qtyMicro = BigInt(rec.qtyMicro);
    } else if (typeof rec.qty === "number" && Number.isFinite(rec.qty) && rec.qty > 0) {
      qtyMicro = parseDecimalToMicroUnits(rec.qty);
    }
    if (!qtyMicro || qtyMicro <= 0n) return undefined;

    const costBasisIdr =
      typeof rec.costBasisIdr === "string" && /^\d+$/.test(rec.costBasisIdr)
        ? rec.costBasisIdr
        : undefined;

    batches.push({
      qty: microUnitsToDisplayNumber(qtyMicro),
      qtyMicro: qtyMicro.toString(),
      ...(costBasisIdr ? { costBasisIdr } : {}),
      boughtAtMs: Math.floor(rec.boughtAtMs),
      boughtActiveMs:
        typeof rec.boughtActiveMs === "number" && Number.isFinite(rec.boughtActiveMs)
          ? Math.floor(rec.boughtActiveMs)
          : activeMarketTime(Math.floor(rec.boughtAtMs)),
      price: rec.price,
    });
  }
  return batches.length > 0 ? batches : undefined;
}

function resolveBatchMicro(batch: StockLotState): bigint {
  return batch.qtyMicro && /^\d+$/.test(batch.qtyMicro)
    ? BigInt(batch.qtyMicro)
    : (parseDecimalToMicroUnits(batch.qty) ?? 0n);
}

function resolveBatchCostIdr(batch: StockLotState, batchMicro: bigint): bigint {
  if (batch.costBasisIdr && /^\d+$/.test(batch.costBasisIdr)) {
    return BigInt(batch.costBasisIdr);
  }
  const unitPriceIdr = /^\d+$/.test(batch.price) ? BigInt(batch.price) : 0n;
  return (batchMicro * unitPriceIdr) / CRYPTO_MICRO_UNITS;
}

function buildMetaFromBatches(batches: StockLotState[]): {
  totalMicro: bigint;
  meta: CryptoHoldingMeta | null;
} {
  if (batches.length === 0) return { totalMicro: 0n, meta: null };
  let totalMicro = 0n;
  let totalCostIdr = 0n;
  for (const batch of batches) {
    const qtyMicro = resolveBatchMicro(batch);
    totalMicro += qtyMicro;
    totalCostIdr += resolveBatchCostIdr(batch, qtyMicro);
  }
  if (totalMicro <= 0n) return { totalMicro: 0n, meta: null };
  const avgPriceIdr = (totalCostIdr * CRYPTO_MICRO_UNITS) / totalMicro;
  return {
    totalMicro,
    meta: {
      boughtAt: batches[0]?.boughtAtMs ?? 0,
      microUnits: totalMicro.toString(),
      avgPrice: avgPriceIdr.toString(),
      batches: batches.map((b) => ({ ...b })),
    },
  };
}

/** Menormalkan batch FIFO kripto agar selalu akurat hingga 8 angka di belakang koma. */
export function normalizeCryptoBatches(
  holdingMicro: bigint,
  meta: CryptoHoldingMeta | undefined,
  fallbackPriceMicroIdr: bigint,
  fallbackBoughtAtMs: number,
): StockLotState[] {
  if (holdingMicro <= 0n) return [];
  const existing = meta?.batches ?? [];
  if (existing.length > 0) {
    let sumMicro = 0n;
    for (const batch of existing) {
      sumMicro += resolveBatchMicro(batch);
    }
    if (sumMicro === holdingMicro) {
      return existing.map((b) => {
        const qtyMicro = resolveBatchMicro(b);
        return {
          ...b,
          qty: microUnitsToDisplayNumber(qtyMicro),
          qtyMicro: qtyMicro.toString(),
        };
      });
    }
  }

  const boughtAtMs = meta?.boughtAt && meta.boughtAt > 0 ? meta.boughtAt : fallbackBoughtAtMs;
  const avgUnitIdr = meta?.avgPrice && /^\d+$/.test(meta.avgPrice) ? BigInt(meta.avgPrice) : 0n;
  const costIdr =
    avgUnitIdr > 0n
      ? (holdingMicro * avgUnitIdr) / CRYPTO_MICRO_UNITS
      : computeMicroUnitsValueIdr(holdingMicro, fallbackPriceMicroIdr);

  return [
    {
      qty: microUnitsToDisplayNumber(holdingMicro),
      qtyMicro: holdingMicro.toString(),
      costBasisIdr: costIdr.toString(),
      boughtAtMs,
      boughtActiveMs: activeMarketTime(boughtAtMs),
      price: fallbackPriceMicroIdr.toString(),
    },
  ];
}

/** Menambahkan batch pembelian kripto baru tanpa mereset timer hold 3 jam batch lama. */
export function appendCryptoBatch(
  prevHoldingMicro: bigint,
  prevMeta: CryptoHoldingMeta | undefined,
  addedMicro: bigint,
  grossCostIdr: bigint,
  feeIdr: bigint,
  priceMicroIdr: bigint,
  nowMs: number,
  fallbackBoughtAtMs: number,
): { newHoldingMicro: bigint; meta: CryptoHoldingMeta } {
  const batches = normalizeCryptoBatches(
    prevHoldingMicro,
    prevMeta,
    priceMicroIdr,
    fallbackBoughtAtMs,
  );
  const totalBatchCost = grossCostIdr + feeIdr;
  batches.push({
    qty: microUnitsToDisplayNumber(addedMicro),
    qtyMicro: addedMicro.toString(),
    costBasisIdr: totalBatchCost.toString(),
    boughtAtMs: nowMs,
    boughtActiveMs: activeMarketTime(nowMs),
    price: priceMicroIdr.toString(),
  });
  const built = buildMetaFromBatches(batches);
  if (!built.meta) {
    throw new Error("Batch kripto tidak boleh kosong setelah pembelian");
  }
  return {
    newHoldingMicro: built.totalMicro,
    meta: built.meta,
  };
}

/** Menghitung rincian koin yang sudah matang (>= 3 jam) vs masih terkunci. */
export function inspectCryptoBatchMaturity(
  holdingMicro: bigint,
  meta: CryptoHoldingMeta | undefined,
  fallbackPriceMicroIdr: bigint,
  nowMs: number,
  fallbackBoughtAtMs: number,
): CryptoBatchMaturitySummary {
  const batches = normalizeCryptoBatches(
    holdingMicro,
    meta,
    fallbackPriceMicroIdr,
    fallbackBoughtAtMs,
  );
  let matureMicro = 0n;
  let lockedMicro = 0n;
  let nextUnlockInMs = 0;

  for (const batch of batches) {
    const qtyMicro = resolveBatchMicro(batch);
    const heldMs = Math.max(0, nowMs - batch.boughtAtMs);
    if (heldMs >= CRYPTO_HOLD_LOCK_MS) {
      matureMicro += qtyMicro;
    } else {
      lockedMicro += qtyMicro;
      const rem = CRYPTO_HOLD_LOCK_MS - heldMs;
      if (nextUnlockInMs === 0 || rem < nextUnlockInMs) {
        nextUnlockInMs = rem;
      }
    }
  }

  return {
    totalMicro: holdingMicro,
    matureMicro,
    lockedMicro,
    nextUnlockInMs,
  };
}

function defaultFormatWait(ms: number): string {
  const totalSec = Math.max(1, Math.ceil(ms / 1_000));
  const hours = Math.floor(totalSec / 3_600);
  const mins = Math.floor((totalSec % 3_600) / 60);
  if (hours > 0 && mins > 0) return `${String(hours)}j ${String(mins)}m`;
  if (hours > 0) return `${String(hours)}j`;
  return mins > 0 ? `${String(mins)}m` : `${String(totalSec)}d`;
}

/** Menjual batch FIFO yang sudah ditahan >= 3 jam dengan pajak penjualan flat 1%. */
export function settleCryptoSaleBatches(input: {
  symbol: string;
  holdingMicro: bigint;
  meta: CryptoHoldingMeta | undefined;
  sellMicroOrAll: bigint | "all";
  priceMicroIdr: bigint;
  nowMs: number;
  fallbackBoughtAtMs: number;
  formatDuration?: (ms: number) => string;
}): CryptoSaleSettlement {
  const formatWait = input.formatDuration ?? defaultFormatWait;
  const batches = normalizeCryptoBatches(
    input.holdingMicro,
    input.meta,
    input.priceMicroIdr,
    input.fallbackBoughtAtMs,
  );
  const maturity = inspectCryptoBatchMaturity(
    input.holdingMicro,
    input.meta,
    input.priceMicroIdr,
    input.nowMs,
    input.fallbackBoughtAtMs,
  );

  if (maturity.matureMicro <= 0n) {
    throw new AppUserError(
      `Koin *${input.symbol}* harus ditahan minimal *3 jam* sebelum bisa dijual. Batch tertua siap dijual dalam *${formatWait(maturity.nextUnlockInMs)}* lagi.`,
    );
  }

  const targetSellMicro =
    input.sellMicroOrAll === "all" ? maturity.matureMicro : input.sellMicroOrAll;

  if (targetSellMicro <= 0n || targetSellMicro > input.holdingMicro) {
    throw new AppUserError(
      `Kamu hanya punya *${formatCryptoUnits(input.holdingMicro)} ${input.symbol}* di portofolio.`,
    );
  }
  if (targetSellMicro > maturity.matureMicro) {
    throw new AppUserError(
      `Hanya *${formatCryptoUnits(maturity.matureMicro)} ${input.symbol}* yang sudah melewati hold 3 jam (sisa *${formatCryptoUnits(maturity.lockedMicro)} ${input.symbol}* masih terkunci, batch berikutnya terbuka dalam *${formatWait(maturity.nextUnlockInMs)}*). Gunakan *.crypto sell ${input.symbol.toLowerCase()} all* untuk jual yang sudah siap.`,
    );
  }

  let leftMicro = targetSellMicro;
  let totalCostBasis = 0n;
  const remainingBatches: StockLotState[] = [];

  for (const batch of batches) {
    const batchMicro = resolveBatchMicro(batch);
    const heldMs = Math.max(0, input.nowMs - batch.boughtAtMs);
    if (leftMicro <= 0n || heldMs < CRYPTO_HOLD_LOCK_MS) {
      remainingBatches.push(batch);
      continue;
    }

    const takenMicro = leftMicro < batchMicro ? leftMicro : batchMicro;
    const batchCost = resolveBatchCostIdr(batch, batchMicro);
    const sliceCost = takenMicro === batchMicro ? batchCost : (batchCost * takenMicro) / batchMicro;
    totalCostBasis += sliceCost;
    leftMicro -= takenMicro;

    if (takenMicro < batchMicro) {
      const remMicro = batchMicro - takenMicro;
      const remCost = batchCost > sliceCost ? batchCost - sliceCost : 0n;
      remainingBatches.push({
        ...batch,
        qty: microUnitsToDisplayNumber(remMicro),
        qtyMicro: remMicro.toString(),
        costBasisIdr: remCost.toString(),
      });
    }
  }

  const grossProceeds = computeMicroUnitsValueIdr(targetSellMicro, input.priceMicroIdr);
  const exchangeFee = (grossProceeds * CRYPTO_FLAT_FEE_BPS) / 10_000n;
  const netProceeds = grossProceeds > exchangeFee ? grossProceeds - exchangeFee : 0n;
  const realizedPnl = netProceeds - totalCostBasis;
  const builtRemaining = buildMetaFromBatches(remainingBatches);

  return {
    soldMicro: targetSellMicro,
    remainingMicro: builtRemaining.totalMicro,
    remainingMeta: builtRemaining.meta,
    grossProceeds,
    exchangeFee,
    capitalGainTax: 0n,
    totalFee: exchangeFee,
    netProceeds,
    realizedPnl,
    sellTaxBps: Number(CRYPTO_FLAT_FEE_BPS),
  };
}
