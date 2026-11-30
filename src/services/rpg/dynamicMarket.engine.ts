import { randomInt } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { logger } from "../../config/logger";

/** Biaya bursa saat membeli Kripto / Saham: 1% (100 bps). */
export const EXCHANGE_BUY_FEE_BPS = 100;
/** Pajak bursa normal saat menjual Kripto / Saham (>= 8 jam): 1.5% (150 bps). */
export const EXCHANGE_SELL_TAX_BPS = 150;
/** Pajak scalping menengah (ditahan 3 - 8 jam): 5% (500 bps). */
export const EXCHANGE_SCALP_MEDIUM_TAX_BPS = 500;
/** Pajak scalping cepat (ditahan < 3 jam): 12% (1.200 bps). */
export const EXCHANGE_SCALP_SHORT_TAX_BPS = 1200;
/** Pajak atas profit bersih (Capital Gain Tax): 10% (1.000 bps). */
export const EXCHANGE_CAPITAL_GAIN_TAX_BPS = 1000;
/** Batas waktu penahanan minimum bebas penalti scalping cepat & menengah. */
export const EXCHANGE_SCALP_SHORT_MS = 3 * 60 * 60 * 1000;
export const EXCHANGE_SCALP_MEDIUM_MS = 8 * 60 * 60 * 1000;
/** Pajak/retribusi pasar saat menjual hasil panen ladang: 1% (100 bps). */
export const COMMODITY_MARKET_TAX_BPS = 100;

export type SellTaxTier = "scalp_short" | "scalp_medium" | "normal";

export interface MarketAssetSeed {
  id: string;
  volatility: number;
  minMultiplier: number;
  maxMultiplier: number;
  targetMeanMultiplier?: number;
}

export interface DynamicMarketConfig {
  marketId: "crypto" | "stocks" | "commodity";
  minRefreshMs: number;
  maxRefreshMs: number;
  shockChance?: number;
  meanPullFactor?: number;
  assets: readonly MarketAssetSeed[];
}

export interface DynamicAssetSnapshot {
  multiplier: number;
  previousMultiplier: number;
  shocked: "pump" | "crash" | null;
}

interface PersistedMarketEntry {
  initializedAtMs: number;
  lastUpdatedAtMs: number;
  nextRefreshAtMs: number;
  assets: Record<string, DynamicAssetSnapshot>;
}

export interface DynamicMarketSnapshot {
  assets: Record<string, DynamicAssetSnapshot>;
  nextRefreshMs: number;
}

const BACKWARD_TEST_CLOCK_THRESHOLD_MS = 3_600_000;
const MAX_CATCHUP_STEPS = 8;
const marketStates = new Map<string, PersistedMarketEntry>();
let diskLoaded = false;

function resolveStateFilePath(): string {
  const sessionEnv = process.env.SESSION_DIR?.trim();
  const baseDir =
    sessionEnv && sessionEnv.length > 0 ? sessionEnv : path.resolve(process.cwd(), "sessions");
  return path.join(baseDir, "market-state.json");
}

function shouldPersistToDisk(): boolean {
  const isTest =
    process.env.NODE_ENV === "test" ||
    process.env.NODE_TEST_CONTEXT !== undefined ||
    process.argv.some((arg) => arg.endsWith(".test.ts") || arg.endsWith(".test.js"));
  return !isTest;
}

function csprngFloat(): number {
  return randomInt(0, 1_000_000) / 1_000_000;
}

function csprngInt(min: number, max: number): number {
  const safeMin = Math.ceil(min);
  const safeMax = Math.floor(max);
  if (safeMax <= safeMin) return safeMin;
  return randomInt(safeMin, safeMax + 1);
}

function clampMultiplier(value: number, seed: MarketAssetSeed): number {
  const clamped = Math.max(seed.minMultiplier, Math.min(seed.maxMultiplier, value));
  return Math.round(clamped * 10_000) / 10_000;
}

function buildInitialAssetSnapshot(seed: MarketAssetSeed): DynamicAssetSnapshot {
  const target = seed.targetMeanMultiplier ?? 1;
  const span = Math.min(0.22, Math.max(0.08, seed.volatility * 0.55));
  const initialMult = clampMultiplier(target + (csprngFloat() * 2 - 1) * span, seed);
  const prevDelta = (csprngFloat() * 2 - 1) * span * 0.7;
  const previousMult = clampMultiplier(initialMult - prevDelta, seed);
  return {
    multiplier: initialMult,
    previousMultiplier: previousMult,
    shocked: null,
  };
}

function stepAssetSnapshot(
  current: DynamicAssetSnapshot,
  seed: MarketAssetSeed,
  shockChance: number,
  meanPullFactor: number,
): DynamicAssetSnapshot {
  const prev = current.multiplier;
  const targetMean = seed.targetMeanMultiplier ?? 1;
  let nextMult: number;
  let shocked: "pump" | "crash" | null = null;

  if (csprngFloat() < shockChance) {
    const isPump = csprngInt(0, 1) === 1;
    const magnitude = 0.16 + csprngFloat() * 0.18; // +16% .. +34% atau -16% .. -34%
    shocked = isPump ? "pump" : "crash";
    nextMult = prev * (isPump ? 1 + magnitude : 1 - magnitude);
  } else {
    const stepAmp = Math.max(0.08, seed.volatility * 0.55);
    const noise = (csprngFloat() + csprngFloat() - 1) * stepAmp;
    const meanPull = (targetMean - prev) * meanPullFactor;
    nextMult = prev * (1 + noise + meanPull);
  }

  let clamped = clampMultiplier(nextMult, seed);
  if (Math.abs(clamped - prev) < 0.01) {
    const nudgeSign = csprngInt(0, 1) === 1 ? 1 : -1;
    clamped = clampMultiplier(prev + nudgeSign * 0.015, seed);
  }

  return {
    multiplier: clamped,
    previousMultiplier: prev,
    shocked,
  };
}

function loadStatesFromDiskOnce(): void {
  if (diskLoaded || !shouldPersistToDisk()) {
    diskLoaded = true;
    return;
  }
  diskLoaded = true;
  const filePath = resolveStateFilePath();
  try {
    if (!fs.existsSync(filePath)) return;
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;

    for (const [marketId, rawEntry] of Object.entries(parsed as Record<string, unknown>)) {
      if (!rawEntry || typeof rawEntry !== "object" || Array.isArray(rawEntry)) continue;
      const entry = rawEntry as Record<string, unknown>;
      if (
        typeof entry.initializedAtMs !== "number" ||
        typeof entry.lastUpdatedAtMs !== "number" ||
        typeof entry.nextRefreshAtMs !== "number" ||
        !entry.assets ||
        typeof entry.assets !== "object"
      ) {
        continue;
      }

      const validAssets: Record<string, DynamicAssetSnapshot> = {};
      for (const [assetId, rawSnap] of Object.entries(entry.assets as Record<string, unknown>)) {
        if (!rawSnap || typeof rawSnap !== "object") continue;
        const snap = rawSnap as Record<string, unknown>;
        if (
          typeof snap.multiplier === "number" &&
          Number.isFinite(snap.multiplier) &&
          typeof snap.previousMultiplier === "number" &&
          Number.isFinite(snap.previousMultiplier)
        ) {
          validAssets[assetId] = {
            multiplier: snap.multiplier,
            previousMultiplier: snap.previousMultiplier,
            shocked:
              snap.shocked === "pump" || snap.shocked === "crash" ? snap.shocked : null,
          };
        }
      }

      marketStates.set(marketId, {
        initializedAtMs: entry.initializedAtMs,
        lastUpdatedAtMs: entry.lastUpdatedAtMs,
        nextRefreshAtMs: entry.nextRefreshAtMs,
        assets: validAssets,
      });
    }
  } catch (error: unknown) {
    logger.warn({ err: error }, "Gagal memuat cache pasar dinamis; membuat state pasar baru");
  }
}

function persistStatesToDisk(): void {
  if (!shouldPersistToDisk()) return;
  const filePath = resolveStateFilePath();
  try {
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    const payload: Record<string, PersistedMarketEntry> = {};
    for (const [k, v] of marketStates.entries()) {
      payload[k] = v;
    }
    const tmpPath = `${filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload), "utf8");
    fs.renameSync(tmpPath, filePath);
  } catch (error: unknown) {
    logger.warn({ err: error }, "Gagal menyimpan state pasar dinamis ke disk");
  }
}

function initMarketState(config: DynamicMarketConfig, nowMs: number): PersistedMarketEntry {
  const assets: Record<string, DynamicAssetSnapshot> = {};
  for (const seed of config.assets) {
    assets[seed.id] = buildInitialAssetSnapshot(seed);
  }
  const entry: PersistedMarketEntry = {
    initializedAtMs: nowMs,
    lastUpdatedAtMs: nowMs,
    nextRefreshAtMs: nowMs + csprngInt(config.minRefreshMs, config.maxRefreshMs),
    assets,
  };
  marketStates.set(config.marketId, entry);
  persistStatesToDisk();
  return entry;
}

/**
 * Mengambil snapshot harga pasar saat ini menggunakan CSPRNG Random-Walk & interval jitter acak.
 * Konsisten untuk seluruh member dalam satu jendela refresh, dan mustahil ditebak polanya.
 */
export function getDynamicMarketSnapshot(
  config: DynamicMarketConfig,
  nowMs: number = Date.now(),
  isMarketOpen = true,
): DynamicMarketSnapshot {
  loadStatesFromDiskOnce();
  const safeNowMs = Number.isFinite(nowMs) ? Math.floor(nowMs) : Date.now();

  let state = marketStates.get(config.marketId);
  if (!state || safeNowMs + BACKWARD_TEST_CLOCK_THRESHOLD_MS < state.lastUpdatedAtMs) {
    state = initMarketState(config, safeNowMs);
  }

  let dirty = false;
  for (const seed of config.assets) {
    if (!state.assets[seed.id]) {
      state.assets[seed.id] = buildInitialAssetSnapshot(seed);
      dirty = true;
    }
  }

  if (isMarketOpen && safeNowMs >= state.nextRefreshAtMs) {
    const avgInterval = Math.max(1, Math.round((config.minRefreshMs + config.maxRefreshMs) / 2));
    const elapsedSinceDue = safeNowMs - state.nextRefreshAtMs;
    const stepCount = Math.max(
      1,
      Math.min(MAX_CATCHUP_STEPS, 1 + Math.floor(elapsedSinceDue / avgInterval)),
    );
    const shockChance = config.shockChance ?? 0.12;
    const meanPullFactor = config.meanPullFactor ?? 0.16;

    for (let step = 0; step < stepCount; step += 1) {
      for (const seed of config.assets) {
        const cur = state.assets[seed.id] ?? buildInitialAssetSnapshot(seed);
        state.assets[seed.id] = stepAssetSnapshot(cur, seed, shockChance, meanPullFactor);
      }
    }

    state.lastUpdatedAtMs = safeNowMs;
    state.nextRefreshAtMs = safeNowMs + csprngInt(config.minRefreshMs, config.maxRefreshMs);
    dirty = true;
  }

  if (dirty) {
    persistStatesToDisk();
  }

  const assetsCopy: Record<string, DynamicAssetSnapshot> = {};
  for (const seed of config.assets) {
    const snap = state.assets[seed.id];
    if (snap) {
      assetsCopy[seed.id] = { ...snap };
    }
  }

  return {
    assets: assetsCopy,
    nextRefreshMs: Math.max(1_000, state.nextRefreshAtMs - safeNowMs),
  };
}

/**
 * Menghitung pajak/biaya bursa berbasis basis-points (bps) menggunakan aritmetika BigInt.
 */
export function computeMarketFee(grossAmount: bigint, bps: number): bigint {
  if (grossAmount <= 0n || bps <= 0) return 0n;
  return (grossAmount * BigInt(Math.floor(bps))) / 10_000n;
}

/**
 * Menghitung timestamp pembelian tertimbang agar pembelian susulan tidak mem-bypass
 * batas waktu scalping (< 3 jam / < 8 jam) maupun syarat dividen 24 jam.
 */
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
  if (!boughtAtMs || boughtAtMs <= 0) {
    return {
      sellTaxBps: EXCHANGE_SELL_TAX_BPS,
      tierLabel: "normal",
      heldMs: EXCHANGE_SCALP_MEDIUM_MS,
    };
  }
  const heldMs = Math.max(0, nowMs - boughtAtMs);
  if (heldMs < EXCHANGE_SCALP_SHORT_MS) {
    return { sellTaxBps: EXCHANGE_SCALP_SHORT_TAX_BPS, tierLabel: "scalp_short", heldMs };
  }
  if (heldMs < EXCHANGE_SCALP_MEDIUM_MS) {
    return { sellTaxBps: EXCHANGE_SCALP_MEDIUM_TAX_BPS, tierLabel: "scalp_medium", heldMs };
  }
  return { sellTaxBps: EXCHANGE_SELL_TAX_BPS, tierLabel: "normal", heldMs };
}

export interface MarketSellSettlement {
  sellTaxBps: number;
  tierLabel: SellTaxTier;
  heldMs: number;
  exchangeFee: bigint;
  capitalGainTax: bigint;
  totalFee: bigint;
  netProceeds: bigint;
  realizedPnl: bigint | null;
}

/**
 * Menghitung potongan pajak jual berjenjang anti-scalping (< 3 jam: 12%, 3-8 jam: 5%, >= 8 jam: 1,5%)
 * ditambah pajak profit bersih (Capital Gain Tax 10%) yang seluruhnya disetor ke Kas Grup.
 */
export function calculateMarketSellSettlement(input: {
  grossProceeds: bigint;
  avgUnitCost: bigint;
  quantity: number;
  boughtAtMs?: number;
  nowMs: number;
}): MarketSellSettlement {
  const { sellTaxBps, tierLabel, heldMs } = resolveTieredSellTaxBps(input.boughtAtMs, input.nowMs);
  const exchangeFee = computeMarketFee(input.grossProceeds, sellTaxBps);
  const afterExchange = input.grossProceeds > exchangeFee ? input.grossProceeds - exchangeFee : 0n;

  const hasCostBasis = input.avgUnitCost > 0n;
  const costBasis = hasCostBasis ? input.avgUnitCost * BigInt(input.quantity) : 0n;
  const preTaxProfit = hasCostBasis && afterExchange > costBasis ? afterExchange - costBasis : 0n;
  const capitalGainTax = computeMarketFee(preTaxProfit, EXCHANGE_CAPITAL_GAIN_TAX_BPS);
  const totalFee = exchangeFee + capitalGainTax;
  const netProceeds = afterExchange > capitalGainTax ? afterExchange - capitalGainTax : 0n;
  const realizedPnl = hasCostBasis ? netProceeds - costBasis : null;

  return {
    sellTaxBps,
    tierLabel,
    heldMs,
    exchangeFee,
    capitalGainTax,
    totalFee,
    netProceeds,
    realizedPnl,
  };
}

export function formatSellTaxTierLabel(
  sellTaxBps = EXCHANGE_SELL_TAX_BPS,
  tierLabel?: SellTaxTier,
): string {
  const pctText = (sellTaxBps / 100).toLocaleString("id-ID");
  if (tierLabel === "scalp_short") {
    return `${pctText}% Scalp <3j`;
  }
  if (tierLabel === "scalp_medium") {
    return `${pctText}% Scalp <8j`;
  }
  return `${pctText}% Normal >=8j`;
}

/**
 * Reset seluruh cache state pasar (khusus isolasi pengujian unit).
 */
export function resetDynamicMarketsForTests(): void {
  marketStates.clear();
  diskLoaded = false;
}
