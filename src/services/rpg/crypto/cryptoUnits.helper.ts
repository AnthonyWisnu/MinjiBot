import {
  CRYPTO_MICRO_DECIMALS,
  CRYPTO_MICRO_UNITS,
  CRYPTO_PRICE_MICRO_SCALE,
} from "./crypto.constants";

const COMBINED_MICRO_SCALE = CRYPTO_MICRO_UNITS * CRYPTO_PRICE_MICRO_SCALE;
const MICRO_PRICE_DECIMALS = 6;

export type ParsedCryptoAmountInput =
  | { mode: "units"; unitsMicro: bigint }
  | { mode: "idr"; amountIdr: bigint };

function parseFixedDecimalString(raw: string, decimals: number): bigint | null {
  const cleaned = raw.trim().replace(",", ".");
  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) {
    return null;
  }

  const [wholePart = "0", fracPart = ""] = cleaned.split(".");
  if (fracPart.length > decimals) {
    return null;
  }

  const paddedFrac = fracPart.padEnd(decimals, "0");
  const combined = `${wholePart}${paddedFrac}`;
  return BigInt(combined);
}

/** Mengubah jumlah koin desimal (hingga 8 angka di belakang koma) ke BigInt micro-units (10^-8). */
export function parseDecimalToMicroUnits(raw: string | number): bigint | null {
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw <= 0) return null;
    const normalized = raw.toFixed(CRYPTO_MICRO_DECIMALS).replace(/\.?0+$/, "");
    return parseFixedDecimalString(normalized, CRYPTO_MICRO_DECIMALS);
  }
  const value = parseFixedDecimalString(raw, CRYPTO_MICRO_DECIMALS);
  return value !== null && value > 0n ? value : null;
}

/**
 * Mem-parsing input angka beli/jual kripto dari pengguna.
 * Mendukung jumlah koin desimal (`0.002`) maupun nominal Rupiah (`500rb`, `1.5jt`, `rp 250000`).
 */
export function parseCryptoAmountInput(rawArgs: string[]): ParsedCryptoAmountInput | null {
  const joined = rawArgs.join(" ").trim().toLowerCase();
  if (!joined) return null;

  const rupiahExplicit = /^(?:rp|idr)\s*(.+)$/.exec(joined);
  const compactSuffix = /^(\d+(?:[.,]\d+)?)\s*(rb|ribu|k|jt|juta|m|miliar|milyar)$/.exec(
    joined.replace(/\s+/g, ""),
  );

  if (rupiahExplicit?.[1]) {
    const parsedIdr = parseIdrShorthand(rupiahExplicit[1]);
    return parsedIdr !== null && parsedIdr > 0n ? { mode: "idr", amountIdr: parsedIdr } : null;
  }

  if (compactSuffix) {
    const parsedIdr = parseIdrShorthand(joined);
    return parsedIdr !== null && parsedIdr > 0n ? { mode: "idr", amountIdr: parsedIdr } : null;
  }

  const single = rawArgs[0]?.trim() ?? "";
  if (!single || rawArgs.length > 1) return null;

  const unitsMicro = parseDecimalToMicroUnits(single);
  return unitsMicro !== null ? { mode: "units", unitsMicro } : null;
}

function parseIdrShorthand(raw: string): bigint | null {
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, "");
  const match = /^(\d+(?:[.,]\d+)?)(rb|ribu|k|jt|juta|m|miliar|milyar)?$/.exec(cleaned);
  if (!match) {
    const digitsOnly = cleaned.replace(/[.,]/g, "");
    return /^\d+$/.test(digitsOnly) ? BigInt(digitsOnly) : null;
  }

  const numStr = (match[1] ?? "0").replace(",", ".");
  const suffix = match[2] ?? "";
  let mult = 1n;
  if (suffix === "rb" || suffix === "ribu" || suffix === "k") mult = 1_000n;
  else if (suffix === "jt" || suffix === "juta") mult = 1_000_000n;
  else if (suffix === "m" || suffix === "miliar" || suffix === "milyar") mult = 1_000_000_000n;

  if (!numStr.includes(".")) {
    return BigInt(numStr) * mult;
  }

  const fixedThousandths = parseFixedDecimalString(numStr, 3);
  if (fixedThousandths === null) return null;
  return (fixedThousandths * mult) / 1_000n;
}

/** Mengubah harga Rupiah (termasuk pecahan seperti 0.065073) ke micro-IDR (10^-6). */
export function parseIdrPriceToMicro(raw: string | number): bigint | null {
  const rawStr =
    typeof raw === "number" ? (Number.isFinite(raw) ? raw.toFixed(MICRO_PRICE_DECIMALS) : "") : raw;
  const trimmed = rawStr.trim().replace(",", ".");
  const match = /^(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) return null;
  const whole = match[1] ?? "0";
  const frac = (match[2] ?? "").slice(0, MICRO_PRICE_DECIMALS).padEnd(MICRO_PRICE_DECIMALS, "0");
  const parsed = BigInt(`${whole}${frac}`);
  return parsed > 0n ? parsed : null;
}

/** Menghitung nilai Rupiah bulat dari jumlah micro-units (10^-8) dan harga micro-IDR (10^-6). */
export function computeMicroUnitsValueIdr(unitsMicro: bigint, priceMicroIdr: bigint): bigint {
  if (unitsMicro <= 0n || priceMicroIdr <= 0n) return 0n;
  return (unitsMicro * priceMicroIdr) / COMBINED_MICRO_SCALE;
}

/** Menghitung jumlah micro-units (10^-8) yang diperoleh dari nominal Rupiah bruto. */
export function computeMicroUnitsFromIdr(amountIdr: bigint, priceMicroIdr: bigint): bigint {
  if (amountIdr <= 0n || priceMicroIdr <= 0n) return 0n;
  return (amountIdr * COMBINED_MICRO_SCALE) / priceMicroIdr;
}

/** Menghitung jumlah micro-units (dibulatkan ke atas) agar nominal >= target Rupiah. */
export function computeCeilMicroUnitsFromIdr(amountIdr: bigint, priceMicroIdr: bigint): bigint {
  if (amountIdr <= 0n || priceMicroIdr <= 0n) return 0n;
  const numerator = amountIdr * COMBINED_SCALE_SAFE();
  const base = numerator / priceMicroIdr;
  return numerator % priceMicroIdr > 0n ? base + 1n : base;
}

function COMBINED_SCALE_SAFE(): bigint {
  return COMBINED_MICRO_SCALE;
}

/** Mengonversi micro-units (10^-8) ke representasi number (maks 8 desimal) untuk tampilan & JSON. */
export function microUnitsToDisplayNumber(unitsMicro: bigint): number {
  if (unitsMicro <= 0n) return 0;
  return Number(unitsMicro) / Number(CRYPTO_MICRO_UNITS);
}

/** Memformat micro-units (10^-8) menjadi teks desimal rapi tanpa nol berlebih di belakang koma. */
export function formatCryptoUnits(unitsMicro: bigint): string {
  if (unitsMicro <= 0n) return "0";
  const whole = unitsMicro / CRYPTO_MICRO_UNITS;
  const frac = unitsMicro % CRYPTO_MICRO_UNITS;
  if (frac === 0n) {
    return whole.toLocaleString("id-ID");
  }
  const fracStr = String(frac).padStart(CRYPTO_MICRO_DECIMALS, "0").replace(/0+$/, "");
  return `${whole.toLocaleString("id-ID")}.${fracStr}`;
}

/** Memformat harga satuan koin (termasuk koin < Rp 1 seperti PEPE) dengan rapi. */
export function formatCryptoPriceIdr(priceMicroIdr: bigint): string {
  if (priceMicroIdr <= 0n) return "Rp 0";
  if (priceMicroIdr >= CRYPTO_PRICE_MICRO_SCALE) {
    const wholeIdr = (priceMicroIdr + CRYPTO_PRICE_MICRO_SCALE / 2n) / CRYPTO_PRICE_MICRO_SCALE;
    return `Rp ${wholeIdr.toLocaleString("id-ID")}`;
  }
  const frac = String(priceMicroIdr).padStart(MICRO_PRICE_DECIMALS, "0").replace(/0+$/, "");
  return `Rp 0,${frac || "0"}`;
}
