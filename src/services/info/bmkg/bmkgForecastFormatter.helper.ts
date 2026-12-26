import { uiBullet, uiHeader, uiSection } from "../../../utils/mobileUi";
import type { DailyWeatherSummary, ForecastTimeSlot } from "./bmkgForecast.helper";

export const BMKG_OFFICIAL_LINKS = {
  home: "https://www.bmkg.go.id/",
  forecast: "https://www.bmkg.go.id/cuaca/prakiraan-cuaca",
  nowcast: "https://nowcasting.bmkg.go.id/",
  satellite: "https://www.bmkg.go.id/cuaca/satelit",
  pm25: "https://www.bmkg.go.id/kualitas-udara/pm25",
} as const;

export interface NightlyDigestBonus {
  activeNowcastCount?: number;
  activeNowcastProvinces?: readonly string[];
  unhealthyPm25?: readonly { location: string; pm25: number; category: string }[];
}

export interface DayPeriodSlot {
  period: "Pagi" | "Siang" | "Sore" | "Malam";
  timeLabel: string;
  condition: string;
  tempC: number;
  humidityPct: number;
  windKmh: number;
}

const RAIN_REGEX = /hujan|petir|badai|gerimis/i;
const STORM_REGEX = /petir|badai|ekstrem/i;
const HEAVY_RAIN_REGEX = /hujan lebat|hujan sedang|lebat/i;

export function isRainyCondition(condition: string): boolean {
  return RAIN_REGEX.test(condition);
}

export function classifyConditionSeverity(
  condition: string,
): "storm" | "heavy" | "rain" | "cloudy" | "clear" {
  if (STORM_REGEX.test(condition)) return "storm";
  if (HEAVY_RAIN_REGEX.test(condition)) return "heavy";
  if (RAIN_REGEX.test(condition)) return "rain";
  if (/cerah$/i.test(condition.trim())) return "clear";
  if (/cerah berawan/i.test(condition)) return "cloudy";
  if (/cerah/i.test(condition)) return "clear";
  return "cloudy";
}

export function hasRainPotential(summary: DailyWeatherSummary): boolean {
  return (
    isRainyCondition(summary.dominantCondition) ||
    summary.slots.some((s) => isRainyCondition(s.condition))
  );
}

function parseSlotHour(timeLabel: string): number {
  const h = Number.parseInt(timeLabel.slice(0, 2), 10);
  return Number.isFinite(h) ? h : 12;
}

export function extractRainWindow(slots: readonly ForecastTimeSlot[]): string | null {
  const rainy = slots.filter((s) => isRainyCondition(s.condition));
  if (rainy.length === 0) return null;
  const first = rainy[0]?.timeLabel;
  const last = rainy[rainy.length - 1]?.timeLabel;
  if (!first) return null;
  if (rainy.length === 1 || first === last) return first;
  return `${first}-${last ?? first}`;
}

export function extractFourDayPeriods(slots: readonly ForecastTimeSlot[]): DayPeriodSlot[] {
  const buckets: {
    period: DayPeriodSlot["period"];
    minHour: number;
    maxHour: number;
    targetHour: number;
  }[] = [
    { period: "Pagi", minHour: 4, maxHour: 10, targetHour: 7 },
    { period: "Siang", minHour: 11, maxHour: 14, targetHour: 12 },
    { period: "Sore", minHour: 15, maxHour: 17, targetHour: 15 },
    { period: "Malam", minHour: 18, maxHour: 23, targetHour: 19 },
  ];

  const out: DayPeriodSlot[] = [];
  for (const bucket of buckets) {
    let pick: ForecastTimeSlot | null = null;
    let bestDiff = Number.POSITIVE_INFINITY;
    for (const slot of slots) {
      const hour = parseSlotHour(slot.timeLabel);
      if (hour < bucket.minHour || hour > bucket.maxHour) continue;
      const diff = Math.abs(hour - bucket.targetHour);
      if (diff < bestDiff) {
        bestDiff = diff;
        pick = slot;
      }
    }
    if (pick) {
      out.push({ period: bucket.period, ...pick });
    }
  }
  return out;
}

export function summarizeForecastSources(summaries: readonly DailyWeatherSummary[]): string {
  if (summaries.length === 0) return "BMKG";
  const bmkgCount = summaries.filter((s) => s.source === "BMKG").length;
  if (bmkgCount === summaries.length) return "BMKG Indonesia";
  if (bmkgCount === 0) return "Prakiraan Cuaca Harian";
  return "BMKG Indonesia";
}

export function buildWeatherAdvice(summaries: readonly DailyWeatherSummary[]): string {
  const rainCount = summaries.filter(hasRainPotential).length;
  const maxTemp = Math.max(...summaries.map((s) => s.maxTempC));
  const maxWind = Math.max(...summaries.map((s) => s.maxWindKmh));
  const notes: string[] = [];

  if (rainCount > 0) {
    notes.push("siapkan payung/jas hujan");
  } else {
    notes.push("cuaca relatif kondusif untuk aktivitas luar");
  }
  if (maxWind >= 25) {
    notes.push("waspada angin kencang");
  }
  if (maxTemp >= 33) {
    notes.push("perbanyak minum air di siang hari");
  }
  const text = notes.join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1) + ".";
}

function formatCompactCityLine(s: DailyWeatherSummary): string {
  const rainWin = extractRainWindow(s.slots);
  const rainPart = rainWin ? `\n  Rawan hujan: ${rainWin}` : "";
  return uiBullet(
    `*${s.locationName}*: ${s.dominantCondition} (${String(s.minTempC)}-${String(s.maxTempC)}°C, ${String(s.avgHumidityPct)}%)${rainPart}`,
  );
}

export function formatDailyForecastDetail(summary: DailyWeatherSummary): string {
  const rainWindow = extractRainWindow(summary.slots);
  const slotLines = summary.slots
    .slice(0, 8)
    .map(
      (s) =>
        uiBullet(
          `*${s.timeLabel}* · ${s.condition}\n  ${String(Math.round(s.tempC))}°C · Lembap ${String(Math.round(s.humidityPct))}% · Angin ${String(Math.round(s.windKmh))} km/j`,
        ),
    );

  return [
    uiHeader("PRAKIRAAN CUACA BESOK"),
    `Lokasi: *${summary.locationName}* (${summary.province})`,
    `Tanggal: ${summary.targetDateLabel}`,
    ...(summary.source === "BMKG" ? ["Sumber: BMKG Indonesia"] : []),
    `Kondisi: *${summary.dominantCondition}*`,
    `Suhu: *${String(summary.minTempC)}°C - ${String(summary.maxTempC)}°C*`,
    `Kelembapan: ~${String(summary.avgHumidityPct)}%`,
    `Angin Maks: ${String(summary.maxWindKmh)} km/j`,
    ...(rainWindow ? [`Jam Rawan Hujan: *${rainWindow}*`] : []),
    ...(slotLines.length > 0 ? ["", uiSection("Prakiraan Per Jam"), ...slotLines] : []),
    "",
    uiSection("Tautan Resmi BMKG"),
    uiBullet(`Prakiraan: ${BMKG_OFFICIAL_LINKS.forecast}`),
    uiBullet(`Peta Peringatan: ${BMKG_OFFICIAL_LINKS.nowcast}`),
    uiBullet(`Satelit: ${BMKG_OFFICIAL_LINKS.satellite}`),
  ].join("\n");
}

function buildBonusStatusLines(bonus?: NightlyDigestBonus): string[] {
  if (!bonus) return [];
  const lines: string[] = [];
  if (bonus.activeNowcastCount && bonus.activeNowcastCount > 0) {
    const provs = (bonus.activeNowcastProvinces ?? []).slice(0, 4);
    const provNote = provs.length > 0 ? ` (${provs.join(", ")})` : "";
    lines.push(uiBullet(`Peringatan cuaca aktif: ${String(bonus.activeNowcastCount)}${provNote}`));
  }
  if (bonus.unhealthyPm25 && bonus.unhealthyPm25.length > 0) {
    const shown = bonus.unhealthyPm25
      .slice(0, 3)
      .map((s) => `${s.location} ${String(s.pm25)}`)
      .join(", ");
    const more =
      bonus.unhealthyPm25.length > 3 ? ` (+${String(bonus.unhealthyPm25.length - 3)} lagi)` : "";
    lines.push(uiBullet(`Udara tidak sehat (PM2.5): ${shown} µg/m³${more}`));
  }
  return lines;
}

export function formatNightlyForecastDigest(
  targetDateLabel: string,
  summaries: readonly DailyWeatherSummary[],
  bonus?: NightlyDigestBonus,
): string {
  if (summaries.length === 0) {
    return `${uiHeader("RINGKASAN CUACA BESOK")}\nData prakiraan belum tersedia saat ini.`;
  }

  const rainy = summaries.filter(hasRainPotential);
  const calm = summaries.filter((s) => !hasRainPotential(s));
  const hottest = summaries.reduce((a, b) => (b.maxTempC > a.maxTempC ? b : a));
  const coldest = summaries.reduce((a, b) => (b.minTempC < a.minTempC ? b : a));
  const windiest = summaries.reduce((a, b) => (b.maxWindKmh > a.maxWindKmh ? b : a));

  const maxRainShown = summaries.length > 10 ? 6 : 8;
  const maxCalmShown = summaries.length > 10 ? 4 : 8;
  const rainLines = rainy.slice(0, maxRainShown).map(formatCompactCityLine);
  if (rainy.length > maxRainShown) {
    rainLines.push(uiBullet(`...dan ${String(rainy.length - maxRainShown)} kota rawan hujan lainnya`));
  }
  const calmLines = calm.slice(0, maxCalmShown).map(formatCompactCityLine);
  if (calm.length > maxCalmShown) {
    calmLines.push(uiBullet(`...dan ${String(calm.length - maxCalmShown)} kota lainnya`));
  }

  const bonusLines = buildBonusStatusLines(bonus);
  const lines = [
    uiHeader("RINGKASAN CUACA BESOK"),
    `Tanggal: ${targetDateLabel}`,
    `Sumber: ${summarizeForecastSources(summaries)}`,
    "",
    uiSection("Ringkasan"),
    uiBullet(`Potensi hujan: *${String(rainy.length)} dari ${String(summaries.length)} kota*`),
    uiBullet(`Terpanas: *${hottest.locationName}* (${String(hottest.maxTempC)}°C)`),
    uiBullet(`Terdingin: *${coldest.locationName}* (${String(coldest.minTempC)}°C)`),
    ...(windiest.maxWindKmh >= 18
      ? [uiBullet(`Angin maks: ${windiest.locationName} (${String(windiest.maxWindKmh)} km/j)`)]
      : []),
    uiBullet(`Saran: ${buildWeatherAdvice(summaries)}`),
    ...(rainLines.length > 0
      ? ["", uiSection(`Waspada Hujan (${String(rainy.length)})`), ...rainLines]
      : []),
    ...(calmLines.length > 0
      ? ["", uiSection(`Cerah / Berawan (${String(calm.length)})`), ...calmLines]
      : []),
    ...(bonusLines.length > 0 ? ["", uiSection("Status Aktif Malam Ini"), ...bonusLines] : []),
    "",
    uiSection("Tautan Resmi BMKG"),
    uiBullet(`Prakiraan: ${BMKG_OFFICIAL_LINKS.forecast}`),
    uiBullet(`Peta Peringatan: ${BMKG_OFFICIAL_LINKS.nowcast}`),
    uiBullet(`Satelit: ${BMKG_OFFICIAL_LINKS.satellite}`),
    uiBullet(`Kualitas Udara: ${BMKG_OFFICIAL_LINKS.pm25}`),
    "",
    "_Detail kota: *.cuacabesok <kota>* · Satelit: *.satelit hujan* · *.bmkg off*_",
  ];

  return lines.join("\n");
}
