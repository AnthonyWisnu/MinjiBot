import type { safeFetchExternal } from "../../../utils/urlValidator";
import { type CuacaInfo, PUBLIC_INFO_USER_AGENT } from "../public/publicInfo.types";
import { findBmkgCityEntry, type BmkgCityEntry } from "./bmkgCities.catalog";

interface BmkgCurrentSlot {
  utc_datetime?: string;
  local_datetime?: string;
  t?: number;
  hu?: number;
  ws?: number;
  weather_desc?: string;
}

interface BmkgCurrentResponse {
  lokasi?: {
    provinsi?: string;
    kotkab?: string;
    kecamatan?: string;
    timezone?: string;
  };
  data?: {
    cuaca?: (BmkgCurrentSlot[] | BmkgCurrentSlot)[];
  }[];
}

function parseSlotEpochMs(slot: BmkgCurrentSlot): number | null {
  if (typeof slot.utc_datetime === "string" && slot.utc_datetime.trim()) {
    const normalized = slot.utc_datetime.trim().replace(" ", "T");
    const withZone = /Z|[+-]\d{2}:?\d{2}$/i.test(normalized) ? normalized : `${normalized}Z`;
    const ms = Date.parse(withZone);
    if (Number.isFinite(ms)) return ms;
  }
  if (typeof slot.local_datetime === "string" && slot.local_datetime.trim()) {
    const normalized = slot.local_datetime.trim().replace(" ", "T");
    const withZone = /Z|[+-]\d{2}:?\d{2}$/i.test(normalized) ? normalized : `${normalized}+07:00`;
    const ms = Date.parse(withZone);
    if (Number.isFinite(ms)) return ms;
  }
  return null;
}

function pickClosestBmkgSlot(
  slots: readonly BmkgCurrentSlot[],
  nowMs: number,
): BmkgCurrentSlot | null {
  let best: BmkgCurrentSlot | null = null;
  let bestDiff = Number.POSITIVE_INFINITY;

  for (const slot of slots) {
    const ts = parseSlotEpochMs(slot);
    if (ts === null) continue;
    const diff = Math.abs(ts - nowMs);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = slot;
    }
  }

  return best ?? slots[0] ?? null;
}

export async function fetchBmkgCurrentWeatherByEntry(
  fetchFn: typeof safeFetchExternal,
  entry: BmkgCityEntry,
  now = new Date(),
): Promise<CuacaInfo | null> {
  if (!entry.adm4) return null;

  const resp = await fetchFn(`https://www.bmkg.go.id/publik/cuaca/${entry.adm4}`, {
    allowedDomains: ["www.bmkg.go.id", "api.bmkg.go.id", "bmkg.go.id"],
    headers: { Accept: "application/json", "User-Agent": PUBLIC_INFO_USER_AGENT },
    signal: AbortSignal.timeout(7_000),
  });
  if (!resp.ok) {
    await resp.body?.cancel();
    return null;
  }

  const json = (await resp.json()) as BmkgCurrentResponse;
  const rawCuaca = json.data?.[0]?.cuaca ?? [];
  const allSlots: BmkgCurrentSlot[] = [];
  for (const chunk of rawCuaca) {
    if (Array.isArray(chunk)) allSlots.push(...chunk);
    else allSlots.push(chunk);
  }
  if (allSlots.length === 0) return null;

  const slot = pickClosestBmkgSlot(allSlots, now.getTime());
  if (!slot || typeof slot.t !== "number") return null;

  const timeLabel =
    typeof slot.local_datetime === "string" && slot.local_datetime.length >= 16
      ? slot.local_datetime.slice(11, 16)
      : undefined;

  return {
    cityName: entry.city,
    country: json.lokasi?.provinsi ?? entry.province,
    temperatureC: slot.t,
    feelsLikeC: slot.t,
    humidityPct: typeof slot.hu === "number" ? slot.hu : 0,
    windKmh: typeof slot.ws === "number" ? slot.ws : 0,
    condition: slot.weather_desc?.trim() ?? "Berawan",
    timezone: json.lokasi?.timezone ?? "Asia/Jakarta",
    source: "BMKG",
    ...(timeLabel ? { observationTime: timeLabel } : {}),
  };
}

export async function fetchBmkgCurrentWeather(
  fetchFn: typeof safeFetchExternal,
  rawCity: string,
  now = new Date(),
): Promise<CuacaInfo | null> {
  const entry = findBmkgCityEntry(rawCity);
  if (!entry?.adm4) return null;
  try {
    return await fetchBmkgCurrentWeatherByEntry(fetchFn, entry, now);
  } catch {
    return null;
  }
}
