import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { logger } from "../../../config/logger";
import { toWibDateKey } from "../../../utils/wibDate";

export type MarketRegime = "bull" | "sideways" | "bear";
interface DayQuoteState {
  day: string;
  opening: number;
  last: number;
  previousDisplay: number;
  lastRaw: number;
  lastAt: number;
}
const states = new Map<string, DayQuoteState>();
let loaded = false;
let marketSecretSalt = randomBytes(16).toString("hex");

function hash(text: string): number {
  let value = 2166136261;
  for (const char of text) value = Math.imul(value ^ char.charCodeAt(0), 16777619);
  return value >>> 0;
}

function stateFile(): string {
  const dir = process.env.SESSION_DIR?.trim();
  return path.join(dir && dir.length > 0 ? dir : path.resolve(process.cwd(), "sessions"), "stock-daily-state.json");
}

function shouldPersist(): boolean {
  return process.env.NODE_ENV !== "test" && process.env.NODE_TEST_CONTEXT === undefined &&
    !process.argv.some((arg) => arg.endsWith(".test.ts") || arg.endsWith(".test.js"));
}

function loadOnce(): void {
  if (loaded) return;
  loaded = true;
  if (!shouldPersist()) return;
  try {
    const file = stateFile();
    if (!fs.existsSync(file)) return;
    const data: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!data || typeof data !== "object" || Array.isArray(data)) return;
    const rawObj = data as Record<string, unknown>;
    if (typeof rawObj._salt === "string" && rawObj._salt.length >= 16) {
      marketSecretSalt = rawObj._salt;
    }
    const entriesSource =
      rawObj.quotes && typeof rawObj.quotes === "object" && !Array.isArray(rawObj.quotes)
        ? (rawObj.quotes as Record<string, unknown>)
        : rawObj;
    for (const [key, raw] of Object.entries(entriesSource)) {
      if (key === "_salt" || !raw || typeof raw !== "object" || Array.isArray(raw)) continue;
      const entry = raw as Record<string, unknown>;
      if (typeof entry.day === "string" && typeof entry.opening === "number" &&
          Number.isFinite(entry.opening) && entry.opening > 0 && typeof entry.last === "number" &&
          Number.isFinite(entry.last) && entry.last > 0 && typeof entry.lastAt === "number" &&
          Number.isFinite(entry.lastAt)) {
        const previousDisplay =
          typeof entry.previousDisplay === "number" && Number.isFinite(entry.previousDisplay) && entry.previousDisplay > 0
            ? entry.previousDisplay
            : entry.last;
        const lastRaw =
          typeof entry.lastRaw === "number" && Number.isFinite(entry.lastRaw) && entry.lastRaw > 0
            ? entry.lastRaw
            : entry.last;
        states.set(key, {
          day: entry.day,
          opening: entry.opening,
          last: entry.last,
          previousDisplay,
          lastRaw,
          lastAt: entry.lastAt,
        });
      }
    }
  } catch (error: unknown) {
    logger.warn({ err: error }, "Gagal membaca batas harga harian saham");
  }
}

function persist(): void {
  if (!shouldPersist()) return;
  try {
    const target = stateFile();
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const temporary = `${target}.tmp`;
    const payload = {
      _salt: marketSecretSalt,
      quotes: Object.fromEntries(states),
    };
    fs.writeFileSync(temporary, JSON.stringify(payload), "utf8");
    fs.renameSync(temporary, target);
  } catch (error: unknown) {
    logger.warn({ err: error }, "Gagal menyimpan batas harga harian saham");
  }
}

export function getMarketRegime(day: string): MarketRegime {
  loadOnce();
  return (["bull", "sideways", "bear"] as const)[hash(`${marketSecretSalt}:${day}`) % 3] ?? "sideways";
}

export function getSectorNews(day: string, sector: string): number {
  loadOnce();
  return ((hash(`${marketSecretSalt}:${day}:${sector}`) % 7) - 3) / 100;
}

export function resolveDailyStockMultiplier(input: {
  symbol: string; sector: string; volatility: number; raw: number; previous: number;
  nowMs: number; isOpen: boolean;
}): { multiplier: number; previous: number; opening: number; limit: number; regime: MarketRegime; sectorNews: number } {
  loadOnce();
  const day = toWibDateKey(new Date(input.nowMs));
  const regime = getMarketRegime(day);
  const sectorNews = getSectorNews(day, input.sector);
  const limit = 0.15 + Math.min(1, Math.max(0, input.volatility)) * 0.1;
  let current = states.get(input.symbol);
  let dirty = false;
  if (!current || input.nowMs + 60 * 60 * 1000 < current.lastAt) {
    const initial = Math.max(0.25, Math.min(2.2, input.previous));
    current = {
      day,
      opening: initial,
      last: initial,
      previousDisplay: initial,
      lastRaw: initial,
      lastAt: input.nowMs,
    };
    dirty = true;
  }
  if (current.day !== day && input.isOpen) {
    current = {
      day,
      opening: current.last,
      last: current.last,
      previousDisplay: current.last,
      lastRaw: input.raw,
      lastAt: input.nowMs,
    };
    dirty = true;
  }
  const tickChanged = input.isOpen && Math.abs(input.raw - current.lastRaw) > 1e-9;
  if (tickChanged) {
    current.previousDisplay = current.last;
    current.lastRaw = input.raw;
    const trend = regime === "bull" ? 0.02 : regime === "bear" ? -0.02 : 0;
    const adjusted = input.raw * (1 + trend + sectorNews);
    current.last = Math.max(0.25, Math.min(2.2,
      Math.max(current.opening * (1 - limit), Math.min(current.opening * (1 + limit), adjusted)),
    ));
    dirty = true;
  }
  current.lastAt = input.nowMs;
  states.set(input.symbol, current);
  if (dirty) persist();
  return {
    multiplier: current.last,
    previous: current.previousDisplay,
    opening: current.opening,
    limit,
    regime,
    sectorNews,
  };
}

export function resetMarketRegimeForTests(): void {
  states.clear();
  marketSecretSalt = randomBytes(16).toString("hex");
  loaded = false;
}

export function clearMarketRegimeCacheForSeason(): void {
  states.clear();
  marketSecretSalt = randomBytes(16).toString("hex");
  loaded = false;
  if (shouldPersist()) {
    try {
      const target = stateFile();
      if (fs.existsSync(target)) fs.unlinkSync(target);
    } catch (error: unknown) {
      logger.warn({ err: error }, "Gagal menghapus cache regime saham saat reset Season");
    }
  }
}
