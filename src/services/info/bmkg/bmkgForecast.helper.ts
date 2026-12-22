import { AppUserError } from "../../../errors/appUserError";
import type { BoundedTtlCache } from "../../../utils/ttlCache";
import type { safeFetchExternal } from "../../../utils/urlValidator";
import { describeWmoCode, PUBLIC_INFO_USER_AGENT } from "../public/publicInfo.types";
import { geocodeCityLocation } from "../public/weatherAndGeo.helper";
import { findBmkgCityEntry, type BmkgCityEntry } from "./bmkgCities.catalog";

export interface ForecastTimeSlot {
  timeLabel: string;
  condition: string;
  tempC: number;
  humidityPct: number;
  windKmh: number;
}

export interface DailyWeatherSummary {
  locationName: string;
  province: string;
  targetDateKey: string;
  targetDateLabel: string;
  source: "BMKG" | "Open-Meteo";
  minTempC: number;
  maxTempC: number;
  avgHumidityPct: number;
  maxWindKmh: number;
  dominantCondition: string;
  slots: ForecastTimeSlot[];
}

export function getJakartaDateKey(date: Date, addDays = 0): string {
  const shifted = new Date(date.getTime() + addDays * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(shifted);
}

export function getJakartaHour(date: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    hour12: false,
  }).formatToParts(date);
  return Number.parseInt(parts.find((p) => p.type === "hour")?.value ?? "0", 10);
}

export function formatIndonesianDateLabel(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map((v) => Number.parseInt(v, 10));
  if (!y || !m || !d) return dateKey;
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(new Date(Date.UTC(y, m - 1, d, 5, 0, 0)));
}

function pickDominantCondition(conditions: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const cond of conditions) {
    const clean = cond.trim();
    if (!clean) continue;
    counts.set(clean, (counts.get(clean) ?? 0) + 1);
  }
  let best = "Berawan";
  let max = -1;
  for (const [cond, count] of counts.entries()) {
    const rainBoost = /hujan|petir|badai/i.test(cond) ? 0.5 : 0;
    if (count + rainBoost > max) {
      max = count + rainBoost;
      best = cond;
    }
  }
  return best;
}

interface BmkgAdm4Slot {
  local_datetime?: string;
  t?: number;
  hu?: number;
  ws?: number;
  weather_desc?: string;
}

interface BmkgAdm4Response {
  lokasi?: { provinsi?: string; kotkab?: string; kecamatan?: string };
  data?: { cuaca?: (BmkgAdm4Slot[] | BmkgAdm4Slot)[] }[];
}

export async function fetchBmkgAdm4DailyForecast(
  fetchFn: typeof safeFetchExternal,
  entry: BmkgCityEntry,
  targetDateKey: string,
): Promise<DailyWeatherSummary | null> {
  if (!entry.adm4) return null;

  const resp = await fetchFn(`https://www.bmkg.go.id/publik/cuaca/${entry.adm4}`, {
    allowedDomains: ["www.bmkg.go.id", "api.bmkg.go.id", "bmkg.go.id"],
    headers: { Accept: "application/json", "User-Agent": PUBLIC_INFO_USER_AGENT },
    signal: AbortSignal.timeout(8_000),
  });
  if (!resp.ok) {
    await resp.body?.cancel();
    return null;
  }

  const json = (await resp.json()) as BmkgAdm4Response;
  const rawCuaca = json.data?.[0]?.cuaca ?? [];
  const allSlots: BmkgAdm4Slot[] = [];
  for (const chunk of rawCuaca) {
    if (Array.isArray(chunk)) allSlots.push(...chunk);
    else allSlots.push(chunk);
  }

  const daySlots = allSlots.filter(
    (slot) =>
      typeof slot.local_datetime === "string" && slot.local_datetime.startsWith(targetDateKey),
  );
  if (daySlots.length === 0) return null;

  const mapped: ForecastTimeSlot[] = daySlots.map((slot) => {
    const timePart = (slot.local_datetime ?? "").slice(11, 16) || "--:--";
    return {
      timeLabel: timePart,
      condition: slot.weather_desc?.trim() ?? "Berawan",
      tempC: typeof slot.t === "number" ? slot.t : 0,
      humidityPct: typeof slot.hu === "number" ? slot.hu : 0,
      windKmh: typeof slot.ws === "number" ? slot.ws : 0,
    };
  });

  const temps = mapped.map((s) => s.tempC);
  const hums = mapped.map((s) => s.humidityPct);
  const winds = mapped.map((s) => s.windKmh);

  return {
    locationName: entry.city,
    province: json.lokasi?.provinsi ?? entry.province,
    targetDateKey,
    targetDateLabel: formatIndonesianDateLabel(targetDateKey),
    source: "BMKG",
    minTempC: Math.min(...temps),
    maxTempC: Math.max(...temps),
    avgHumidityPct: Math.round(hums.reduce((a, b) => a + b, 0) / hums.length),
    maxWindKmh: Math.max(...winds),
    dominantCondition: pickDominantCondition(mapped.map((s) => s.condition)),
    slots: mapped,
  };
}

export async function fetchOpenMeteoDailyForecast(
  fetchFn: typeof safeFetchExternal,
  locationName: string,
  province: string,
  lat: number,
  lon: number,
  targetDateKey: string,
): Promise<DailyWeatherSummary> {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${String(lat)}&longitude=${String(lon)}&hourly=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m&timezone=Asia%2FJakarta&forecast_days=3`;
  const resp = await fetchFn(url, {
    allowedDomains: ["api.open-meteo.com"],
    headers: { Accept: "application/json", "User-Agent": PUBLIC_INFO_USER_AGENT },
    signal: AbortSignal.timeout(8_000),
  });
  if (!resp.ok) {
    await resp.body?.cancel();
    throw new AppUserError("Gagal mengambil prakiraan cuaca besok.");
  }

  const json = (await resp.json()) as {
    hourly?: {
      time?: string[];
      temperature_2m?: number[];
      relative_humidity_2m?: number[];
      weather_code?: number[];
      wind_speed_10m?: number[];
    };
  };
  const h = json.hourly;
  const times = h?.time ?? [];
  const sampleHours = new Set(["06:00", "09:00", "12:00", "15:00", "18:00", "21:00"]);
  const dayTemps: number[] = [];
  const dayHums: number[] = [];
  const dayWinds: number[] = [];
  const allConditions: string[] = [];
  const slots: ForecastTimeSlot[] = [];

  for (let i = 0; i < times.length; i += 1) {
    const t = times[i] ?? "";
    if (!t.startsWith(targetDateKey)) continue;
    const temp = h?.temperature_2m?.[i] ?? 0;
    const hum = h?.relative_humidity_2m?.[i] ?? 0;
    const wind = h?.wind_speed_10m?.[i] ?? 0;
    const cond = describeWmoCode(h?.weather_code?.[i] ?? 0);
    dayTemps.push(temp);
    dayHums.push(hum);
    dayWinds.push(wind);
    allConditions.push(cond);
    const clock = t.slice(11, 16);
    if (sampleHours.has(clock)) {
      slots.push({
        timeLabel: clock,
        condition: cond,
        tempC: temp,
        humidityPct: hum,
        windKmh: wind,
      });
    }
  }

  if (dayTemps.length === 0) {
    throw new AppUserError(`Prakiraan cuaca untuk tanggal ${targetDateKey} belum tersedia.`);
  }

  return {
    locationName,
    province,
    targetDateKey,
    targetDateLabel: formatIndonesianDateLabel(targetDateKey),
    source: "Open-Meteo",
    minTempC: Math.round(Math.min(...dayTemps)),
    maxTempC: Math.round(Math.max(...dayTemps)),
    avgHumidityPct: Math.round(dayHums.reduce((a, b) => a + b, 0) / dayHums.length),
    maxWindKmh: Math.round(Math.max(...dayWinds) * 10) / 10,
    dominantCondition: pickDominantCondition(allConditions),
    slots,
  };
}

export async function fetchDailyForecastByCity(
  fetchFn: typeof safeFetchExternal,
  cache: BoundedTtlCache<DailyWeatherSummary>,
  rawCity: string,
  targetDateKey: string,
): Promise<DailyWeatherSummary> {
  const query = rawCity.trim();
  if (query.length < 2 || query.length > 60) {
    throw new AppUserError("Masukkan nama kota yang valid. Contoh: *.cuacabesok Surabaya*");
  }

  const cacheKey = `${query.toLowerCase()}:${targetDateKey}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const catalogEntry = findBmkgCityEntry(query);
  if (catalogEntry) {
    try {
      const bmkg = await fetchBmkgAdm4DailyForecast(fetchFn, catalogEntry, targetDateKey);
      if (bmkg) {
        cache.set(cacheKey, bmkg);
        return bmkg;
      }
    } catch {
      // Fallback ke Open-Meteo bila endpoint BMKG sibuk / 429
    }
    const fallback = await fetchOpenMeteoDailyForecast(
      fetchFn,
      catalogEntry.city,
      catalogEntry.province,
      catalogEntry.lat,
      catalogEntry.lon,
      targetDateKey,
    );
    cache.set(cacheKey, fallback);
    return fallback;
  }

  const loc = await geocodeCityLocation(fetchFn, query);
  const result = await fetchOpenMeteoDailyForecast(
    fetchFn,
    loc.name,
    loc.country,
    loc.latitude,
    loc.longitude,
    targetDateKey,
  );
  cache.set(cacheKey, result);
  return result;
}

export function formatDailyForecastDetail(summary: DailyWeatherSummary): string {
  const slotLines = summary.slots
    .slice(0, 8)
    .map(
      (s) =>
        `- ${s.timeLabel} : ${s.condition} (${String(Math.round(s.tempC))}°C, ${String(Math.round(s.humidityPct))}%)`,
    );

  return [
    "*[ PRAKIRAAN CUACA BESOK ]*",
    `Lokasi   : *${summary.locationName}* (${summary.province})`,
    `Tanggal  : ${summary.targetDateLabel}`,
    `Dominan  : *${summary.dominantCondition}*`,
    `Suhu     : ${String(summary.minTempC)}°C - ${String(summary.maxTempC)}°C`,
    `Kelembapan : ~${String(summary.avgHumidityPct)}% | Angin maks: ${String(summary.maxWindKmh)} km/jam`,
    ...(slotLines.length > 0 ? ["", "Per Jam:", ...slotLines] : []),
    "",
    `_Sumber: ${summary.source}_`,
  ].join("\n");
}

export function formatNightlyForecastDigest(
  targetDateLabel: string,
  summaries: readonly DailyWeatherSummary[],
): string {
  const lines = summaries.map(
    (s) =>
      `- *${s.locationName}* : ${s.dominantCondition} (${String(s.minTempC)}-${String(s.maxTempC)}°C, ${String(s.avgHumidityPct)}%)`,
  );

  return [
    "*[ RINGKASAN CUACA BESOK - BMKG ]*",
    `Tanggal : ${targetDateLabel}`,
    "",
    ...lines,
    "",
    "_Detail per jam: .cuacabesok <kota> | .bmkg off untuk mematikan_",
  ].join("\n");
}
