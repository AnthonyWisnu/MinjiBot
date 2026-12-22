import type { GempaInfo } from "../public/publicInfo.types";
import {
  BMKG_LEGACY_OID_RETENTION_MS,
  BMKG_MAX_SEEN_GEMPA_KEYS,
  BMKG_MAX_SEEN_NIGHTLY_KEYS,
  BMKG_MAX_SEEN_PM25_KEYS,
  BMKG_MAX_SEEN_TSUNAMI_KEYS,
  BMKG_MAX_SEEN_WEATHER_GUIDS,
} from "./bmkg.constants";

const GEMPA_PREFIX = "gempa:";
export const TSUNAMI_PREFIX = "tsunami:";
export const PM25_PREFIX = "pm25:";
export const NIGHTLY_PREFIX = "cuacabesok:";
const RESERVED_PREFIXES = [GEMPA_PREFIX, TSUNAMI_PREFIX, PM25_PREFIX, NIGHTLY_PREFIX] as const;
const GEMPA_REVISION_WINDOW_MS = 120_000;
const GEMPA_REVISION_COORD_DEG = 0.25;

interface ParsedGempaCoords {
  lat: number;
  lon: number;
}

interface StoredGempaEvent {
  tsMs: number | null;
  coords: ParsedGempaCoords | null;
  rawKey: string | null;
}

export interface GempaEvaluation {
  isNew: boolean;
  nextLastGempaKey: string | null;
  nextGempaEntries: string[];
}

export function parseGempaCoords(koordinat: string): ParsedGempaCoords | null {
  const raw = koordinat.trim();
  const decimal = /^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/.exec(raw);
  if (decimal?.[1] && decimal[2]) {
    const lat = Number.parseFloat(decimal[1]);
    const lon = Number.parseFloat(decimal[2]);
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lon) &&
      Math.abs(lat) <= 90 &&
      Math.abs(lon) <= 180
    ) {
      return { lat, lon };
    }
  }
  const compass = /^(\d+(?:\.\d+)?)\s*(LS|LU)\s*[-,\s]\s*(\d+(?:\.\d+)?)\s*(BT|BB)$/i.exec(raw);
  if (compass?.[1] && compass[2] && compass[3] && compass[4]) {
    const latMag = Number.parseFloat(compass[1]);
    const lonMag = Number.parseFloat(compass[3]);
    const lat = compass[2].toUpperCase() === "LS" ? -latMag : latMag;
    const lon = compass[4].toUpperCase() === "BB" ? -lonMag : lonMag;
    if (Number.isFinite(lat) && Number.isFinite(lon)) return { lat, lon };
  }
  return null;
}

export function parseGempaTimestampMs(rawDateTime: string | undefined): number | null {
  if (!rawDateTime) return null;
  const parsed = Date.parse(rawDateTime.trim());
  return Number.isFinite(parsed) ? parsed : null;
}

function buildGempaRawKey(gempa: GempaInfo): string {
  const dt = gempa.dateTime?.trim();
  return dt && dt.length > 0 ? dt : `${gempa.tanggal}|${gempa.jam}|${gempa.koordinat}`.trim();
}

function buildGempaStorageKey(
  rawKey: string,
  tsMs: number | null,
  coords: ParsedGempaCoords | null,
): string {
  if (tsMs !== null) {
    const coordPart = coords ? `${coords.lat.toFixed(2)}:${coords.lon.toFixed(2)}` : "na";
    return `${GEMPA_PREFIX}ev:${String(Math.floor(tsMs / 1000))}:${coordPart}`;
  }
  return `${GEMPA_PREFIX}raw:${rawKey.toLowerCase()}`;
}

function parseStoredGempaEntry(entry: string): StoredGempaEvent | null {
  if (!entry.startsWith(GEMPA_PREFIX)) return null;
  const body = entry.slice(GEMPA_PREFIX.length);
  if (body.startsWith("ev:")) {
    const parts = body.slice(3).split(":");
    const sec = Number.parseInt(parts[0] ?? "", 10);
    const tsMs = Number.isFinite(sec) ? sec * 1000 : null;
    const lat = parts[1] && parts[1] !== "na" ? Number.parseFloat(parts[1]) : Number.NaN;
    const lon = parts[2] ? Number.parseFloat(parts[2]) : Number.NaN;
    const coords = Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
    return { tsMs, coords, rawKey: null };
  }
  if (body.startsWith("raw:")) {
    return { tsMs: null, coords: null, rawKey: body.slice(4) };
  }
  return null;
}

export function evaluateGempaUpdate(
  gempa: GempaInfo | null,
  lastGempaKey: string | null,
  existingEntries: readonly string[],
): GempaEvaluation {
  const existingGempaEntries = existingEntries.filter((entry) => entry.startsWith(GEMPA_PREFIX));
  if (!gempa) {
    return {
      isNew: false,
      nextLastGempaKey: lastGempaKey,
      nextGempaEntries: existingGempaEntries.slice(0, BMKG_MAX_SEEN_GEMPA_KEYS),
    };
  }

  const rawKey = buildGempaRawKey(gempa);
  const tsMs = parseGempaTimestampMs(gempa.dateTime);
  const coords = parseGempaCoords(gempa.koordinat);
  const newEntryKey = buildGempaStorageKey(rawKey, tsMs, coords);

  const history: StoredGempaEvent[] = [];
  for (const entry of existingGempaEntries) {
    const parsed = parseStoredGempaEntry(entry);
    if (parsed) history.push(parsed);
  }
  const lastTsMs = parseGempaTimestampMs(lastGempaKey ?? undefined);
  let latestSeenTsMs = lastTsMs;
  for (const item of history) {
    if (item.tsMs !== null && (latestSeenTsMs === null || item.tsMs > latestSeenTsMs)) {
      latestSeenTsMs = item.tsMs;
    }
  }

  const matchesLastRaw =
    lastGempaKey !== null &&
    (rawKey.toLowerCase() === lastGempaKey.trim().toLowerCase() ||
      (tsMs !== null &&
        lastTsMs !== null &&
        Math.floor(tsMs / 1000) === Math.floor(lastTsMs / 1000)));

  const matchesHistory = history.some((item) => {
    if (item.rawKey !== null && item.rawKey === rawKey.toLowerCase()) return true;
    if (tsMs === null || item.tsMs === null) return false;
    if (Math.floor(tsMs / 1000) === Math.floor(item.tsMs / 1000)) return true;
    if (
      Math.abs(tsMs - item.tsMs) <= GEMPA_REVISION_WINDOW_MS &&
      coords !== null &&
      item.coords !== null &&
      Math.abs(coords.lat - item.coords.lat) <= GEMPA_REVISION_COORD_DEG &&
      Math.abs(coords.lon - item.coords.lon) <= GEMPA_REVISION_COORD_DEG
    ) {
      return true;
    }
    return false;
  });

  const isOlderThanLatest = tsMs !== null && latestSeenTsMs !== null && tsMs < latestSeenTsMs;
  const isNew = !matchesLastRaw && !matchesHistory && !isOlderThanLatest;
  const nextLastGempaKey = isOlderThanLatest ? lastGempaKey : rawKey;
  const nextGempaEntries = [...new Set([newEntryKey, ...existingGempaEntries])].slice(
    0,
    BMKG_MAX_SEEN_GEMPA_KEYS,
  );

  return {
    isNew,
    nextLastGempaKey,
    nextGempaEntries,
  };
}

export function buildGempaBootstrapEntry(gempa: GempaInfo): {
  lastGempaKey: string;
  gempaEntries: string[];
} {
  const rawKey = buildGempaRawKey(gempa);
  const tsMs = parseGempaTimestampMs(gempa.dateTime);
  const coords = parseGempaCoords(gempa.koordinat);
  return {
    lastGempaKey: rawKey,
    gempaEntries: [buildGempaStorageKey(rawKey, tsMs, coords)],
  };
}

export function mergeSeenBmkgEntries(
  nextGempaEntries: readonly string[],
  migratedOrNewWeatherKeys: readonly string[],
  existingEntries: readonly string[],
  nowMs: number,
  parseOid: (rawGuid: string) => { timestampMs: number; provSeq: string } | null,
  extraEntries?: {
    tsunamiEntries?: readonly string[];
    pm25Entries?: readonly string[];
    nightlyEntries?: readonly string[];
  },
): string[] {
  const keptWeather = existingEntries.filter((entry) => {
    if (RESERVED_PREFIXES.some((prefix) => entry.startsWith(prefix))) return false;
    const legacyOid = parseOid(entry);
    if (legacyOid && nowMs - legacyOid.timestampMs > BMKG_LEGACY_OID_RETENTION_MS) {
      return false;
    }
    return true;
  });

  const existingTsunami = existingEntries.filter((e) => e.startsWith(TSUNAMI_PREFIX));
  const existingPm25 = existingEntries.filter((e) => e.startsWith(PM25_PREFIX));
  const existingNightly = existingEntries.filter((e) => e.startsWith(NIGHTLY_PREFIX));

  const mergedWeather = [...new Set([...migratedOrNewWeatherKeys, ...keptWeather])].slice(
    0,
    BMKG_MAX_SEEN_WEATHER_GUIDS,
  );
  const mergedGempa = [...new Set(nextGempaEntries)].slice(0, BMKG_MAX_SEEN_GEMPA_KEYS);
  const mergedTsunami = [...new Set([...(extraEntries?.tsunamiEntries ?? existingTsunami)])].slice(
    0,
    BMKG_MAX_SEEN_TSUNAMI_KEYS,
  );
  const mergedPm25 = [...new Set([...(extraEntries?.pm25Entries ?? existingPm25)])].slice(
    0,
    BMKG_MAX_SEEN_PM25_KEYS,
  );
  const mergedNightly = [...new Set([...(extraEntries?.nightlyEntries ?? existingNightly)])].slice(
    0,
    BMKG_MAX_SEEN_NIGHTLY_KEYS,
  );

  return [...mergedGempa, ...mergedTsunami, ...mergedPm25, ...mergedNightly, ...mergedWeather];
}
