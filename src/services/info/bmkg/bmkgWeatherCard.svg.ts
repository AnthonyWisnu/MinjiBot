import { clampText, escapeXml } from "../../../utils/xml";
import type { DailyWeatherSummary } from "./bmkgForecast.helper";
import {
  classifyConditionSeverity,
  extractFourDayPeriods,
  extractRainWindow,
  hasRainPotential,
  summarizeForecastSources,
  type NightlyDigestBonus,
} from "./bmkgForecastFormatter.helper";

const FONT = "DejaVu Sans, Arial, sans-serif";

interface ConditionTheme {
  accent: string;
  badgeBg: string;
  badgeFg: string;
  label: string;
  kind: "storm" | "heavy" | "rain" | "cloudy" | "clear";
}

function getConditionTheme(condition: string): ConditionTheme {
  const kind = classifyConditionSeverity(condition);
  if (kind === "storm") {
    return {
      accent: "#F87171",
      badgeBg: "#7F1D1D",
      badgeFg: "#FECACA",
      label: "PETIR",
      kind,
    };
  }
  if (kind === "heavy") {
    return {
      accent: "#FB923C",
      badgeBg: "#7C2D12",
      badgeFg: "#FED7AA",
      label: "LEBAT",
      kind,
    };
  }
  if (kind === "rain") {
    return {
      accent: "#38BDF8",
      badgeBg: "#0C4A6E",
      badgeFg: "#BAE6FD",
      label: "HUJAN",
      kind,
    };
  }
  if (kind === "clear") {
    return {
      accent: "#FBBF24",
      badgeBg: "#78350F",
      badgeFg: "#FDE68A",
      label: "CERAH",
      kind,
    };
  }
  return {
    accent: "#94A3B8",
    badgeBg: "#1E293B",
    badgeFg: "#CBD5E1",
    label: "AWAN",
    kind,
  };
}

function renderWeatherIcon(
  kind: ConditionTheme["kind"],
  cx: number,
  cy: number,
  scale = 1,
): string {
  const s = scale;
  if (kind === "clear") {
    return [
      `<g transform="translate(${String(cx)}, ${String(cy)}) scale(${String(s)})">`,
      `<circle cx="0" cy="0" r="8" fill="#FBBF24"/>`,
      `<g stroke="#FDE68A" stroke-width="2" stroke-linecap="round">`,
      `<line x1="0" y1="-14" x2="0" y2="-11"/>`,
      `<line x1="0" y1="11" x2="0" y2="14"/>`,
      `<line x1="-14" y1="0" x2="-11" y2="0"/>`,
      `<line x1="11" y1="0" x2="14" y2="0"/>`,
      `<line x1="-10" y1="-10" x2="-8" y2="-8"/>`,
      `<line x1="8" y1="8" x2="10" y2="10"/>`,
      `<line x1="10" y1="-10" x2="8" y2="-8"/>`,
      `<line x1="-8" y1="8" x2="-10" y2="10"/>`,
      `</g></g>`,
    ].join("");
  }

  const cloudPath = `<path d="M-12 3 A6 6 0 0 1 -7 -7 A8 8 0 0 1 8 -5 A5.5 5.5 0 0 1 12 3 Z" fill="#E2E8F0"/>`;
  if (kind === "cloudy") {
    return `<g transform="translate(${String(cx)}, ${String(cy)}) scale(${String(s)})"><circle cx="6" cy="-7" r="6" fill="#FBBF24" opacity="0.85"/>${cloudPath}</g>`;
  }
  if (kind === "rain" || kind === "heavy") {
    const dropColor = kind === "heavy" ? "#FB923C" : "#38BDF8";
    return [
      `<g transform="translate(${String(cx)}, ${String(cy - 2)}) scale(${String(s)})">`,
      cloudPath,
      `<g stroke="${dropColor}" stroke-width="2.2" stroke-linecap="round">`,
      `<line x1="-7" y1="7" x2="-9" y2="12"/>`,
      `<line x1="0" y1="7" x2="-2" y2="12"/>`,
      `<line x1="7" y1="7" x2="5" y2="12"/>`,
      `</g></g>`,
    ].join("");
  }
  return [
    `<g transform="translate(${String(cx)}, ${String(cy - 2)}) scale(${String(s)})">`,
    `<path d="M-12 3 A6 6 0 0 1 -7 -7 A8 8 0 0 1 8 -5 A5.5 5.5 0 0 1 12 3 Z" fill="#CBD5E1"/>`,
    `<polygon points="1,4 -4,11 0,11 -2,17 5,9 1,9 4,4" fill="#FBBF24"/>`,
    `</g>`,
  ].join("");
}

function selectFeaturedSummaries(summaries: readonly DailyWeatherSummary[], maxCount: number) {
  const severityRank = (s: DailyWeatherSummary): number => {
    const kind = classifyConditionSeverity(s.dominantCondition);
    if (kind === "storm") return 0;
    if (kind === "heavy") return 1;
    if (kind === "rain" || hasRainPotential(s)) return 2;
    if (kind === "cloudy") return 3;
    return 4;
  };
  return [...summaries]
    .sort((a, b) => severityRank(a) - severityRank(b) || b.maxTempC - a.maxTempC)
    .slice(0, maxCount);
}

function renderCityCard(
  s: DailyWeatherSummary,
  x: number,
  y: number,
  w: number,
  h: number,
): string {
  const theme = getConditionTheme(s.dominantCondition);
  const cityText = escapeXml(clampText(s.locationName, 17, "..."));
  const condText = escapeXml(clampText(s.dominantCondition, 19, "..."));
  const provText = escapeXml(clampText(s.province, 20, "..."));
  const srcChip = s.source === "BMKG" ? "BMKG" : "O-M";
  const rainWindow = extractRainWindow(s.slots);
  const periods = extractFourDayPeriods(s.slots);

  const slotW = Math.floor((w - 36 - 3 * 8) / 4);
  const periodSlots = periods.slice(0, 4).map((p, idx) => {
    const pt = getConditionTheme(p.condition);
    const px = x + 18 + idx * (slotW + 8);
    const py = y + 98;
    return [
      `<rect x="${String(px)}" y="${String(py)}" width="${String(slotW)}" height="36" rx="8" fill="#0F172A" fill-opacity="0.72" stroke="#1E293B" stroke-width="1"/>`,
      `<circle cx="${String(px + 13)}" cy="${String(py + 18)}" r="4.5" fill="${pt.accent}"/>`,
      `<text x="${String(px + 24)}" y="${String(py + 15)}" font-family="${FONT}" font-size="11" font-weight="bold" fill="#94A3B8">${p.period}</text>`,
      `<text x="${String(px + 24)}" y="${String(py + 30)}" font-family="${FONT}" font-size="13" font-weight="bold" fill="#F8FAFC">${String(Math.round(p.tempC))}°C</text>`,
    ].join("");
  });

  const rainLine = rainWindow
    ? `<text x="${String(x + 18)}" y="${String(y + 84)}" font-family="${FONT}" font-size="12" fill="${theme.accent}">Rawan hujan: ${escapeXml(rainWindow)}</text>`
    : `<text x="${String(x + 18)}" y="${String(y + 84)}" font-family="${FONT}" font-size="12" fill="#94A3B8">${provText}</text>`;

  return [
    `<g>`,
    `<rect x="${String(x)}" y="${String(y)}" width="${String(w)}" height="${String(h)}" rx="16" fill="#0F172A" fill-opacity="0.88" stroke="#1E293B" stroke-width="1.5"/>`,
    `<rect x="${String(x)}" y="${String(y + 16)}" width="5" height="${String(h - 32)}" rx="2.5" fill="${theme.accent}"/>`,
    renderWeatherIcon(theme.kind, x + 36, y + 36, 0.95),
    `<text x="${String(x + 62)}" y="${String(y + 34)}" font-family="${FONT}" font-size="21" font-weight="bold" fill="#F8FAFC">${cityText}</text>`,
    `<text x="${String(x + 62)}" y="${String(y + 54)}" font-family="${FONT}" font-size="13" fill="#CBD5E1">${condText}</text>`,
    `<rect x="${String(x + w - 88)}" y="${String(y + 16)}" width="70" height="22" rx="11" fill="${theme.badgeBg}"/>`,
    `<text x="${String(x + w - 53)}" y="${String(y + 31)}" text-anchor="middle" font-family="${FONT}" font-size="11" font-weight="bold" fill="${theme.badgeFg}">${theme.label}</text>`,
    `<text x="${String(x + w - 18)}" y="${String(y + 62)}" text-anchor="end" font-family="${FONT}" font-size="25" font-weight="bold" fill="#FFFFFF">${String(s.minTempC)}°-${String(s.maxTempC)}°C</text>`,
    rainLine,
    `<text x="${String(x + w - 18)}" y="${String(y + 84)}" text-anchor="end" font-family="${FONT}" font-size="12" fill="#94A3B8">RH ${String(s.avgHumidityPct)}% | ${String(s.maxWindKmh)} km/j | ${srcChip}</text>`,
    ...(periodSlots.length > 0
      ? periodSlots
      : [
          `<text x="${String(x + 18)}" y="${String(y + 120)}" font-family="${FONT}" font-size="12" fill="#64748B">Ringkasan harian 24 jam</text>`,
        ]),
    `</g>`,
  ].join("");
}

export function buildNightlyWeatherCardSvg(
  targetDateLabel: string,
  summaries: readonly DailyWeatherSummary[],
  bonus?: NightlyDigestBonus,
): { svg: string; width: number; height: number } {
  const width = 960;
  const featured = selectFeaturedSummaries(summaries, 10);
  const cols = featured.length === 1 ? 1 : 2;
  const rows = Math.max(1, Math.ceil(featured.length / cols));
  const cardW = cols === 1 ? 896 : 438;
  const cardH = 148;
  const gapX = 20;
  const gapY = 16;
  const startY = 206;
  const footerH = 56;
  const height = startY + rows * cardH + (rows - 1) * gapY + 24 + footerH;

  const rainCount = summaries.filter(hasRainPotential).length;
  const hottest = summaries.reduce((a, b) => (b.maxTempC > a.maxTempC ? b : a));
  const coldest = summaries.reduce((a, b) => (b.minTempC < a.minTempC ? b : a));
  const sourceLabel = summarizeForecastSources(summaries);
  const overflowCount = Math.max(0, summaries.length - featured.length);
  const nowcastNote =
    bonus?.activeNowcastCount && bonus.activeNowcastCount > 0
      ? `Nowcast aktif: ${String(bonus.activeNowcastCount)}`
      : "Nowcast: aman";

  const cardsSvg = featured
    .map((s, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = 32 + col * (cardW + gapX);
      const y = startY + row * (cardH + gapY);
      return renderCityCard(s, x, y, cardW, cardH);
    })
    .join("\n");

  const footerText =
    overflowCount > 0
      ? `Menampilkan ${String(featured.length)} dari ${String(summaries.length)} kota (+${String(overflowCount)} kota di teks bawah) | ${nowcastNote}`
      : `Sumber: ${sourceLabel} | ${nowcastNote}`;

  const svg = [
    `<svg width="${String(width)}" height="${String(height)}" xmlns="http://www.w3.org/2000/svg">`,
    `<defs>`,
    `<linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">`,
    `<stop offset="0%" stop-color="#060B17"/>`,
    `<stop offset="55%" stop-color="#0B1325"/>`,
    `<stop offset="100%" stop-color="#14213D"/>`,
    `</linearGradient>`,
    `<linearGradient id="accent" x1="0%" y1="0%" x2="100%" y2="0%">`,
    `<stop offset="0%" stop-color="#38BDF8"/>`,
    `<stop offset="50%" stop-color="#818CF8"/>`,
    `<stop offset="100%" stop-color="#34D399"/>`,
    `</linearGradient>`,
    `<radialGradient id="topGlow" cx="50%" cy="50%" r="50%">`,
    `<stop offset="0%" stop-color="#38BDF8" stop-opacity="0.22"/>`,
    `<stop offset="100%" stop-color="#38BDF8" stop-opacity="0"/>`,
    `</radialGradient>`,
    `<radialGradient id="bottomGlow" cx="50%" cy="50%" r="50%">`,
    `<stop offset="0%" stop-color="#6366F1" stop-opacity="0.18"/>`,
    `<stop offset="100%" stop-color="#6366F1" stop-opacity="0"/>`,
    `</radialGradient>`,
    `</defs>`,
    `<rect width="${String(width)}" height="${String(height)}" fill="url(#bg)"/>`,
    `<circle cx="880" cy="40" r="240" fill="url(#topGlow)"/>`,
    `<circle cx="90" cy="${String(height - 30)}" r="220" fill="url(#bottomGlow)"/>`,
    `<rect x="0" y="0" width="${String(width)}" height="6" fill="url(#accent)"/>`,
    renderWeatherIcon(rainCount > 0 ? "rain" : "clear", 64, 62, 1.45),
    `<text x="102" y="58" font-family="${FONT}" font-size="30" font-weight="bold" fill="#FFFFFF">PRAKIRAAN CUACA BESOK</text>`,
    `<text x="102" y="84" font-family="${FONT}" font-size="16" fill="#94A3B8">${escapeXml(targetDateLabel)}</text>`,
    `<rect x="706" y="34" width="222" height="36" rx="18" fill="#0F172A" stroke="#38BDF8" stroke-opacity="0.55" stroke-width="1.5"/>`,
    `<text x="817" y="57" text-anchor="middle" font-family="${FONT}" font-size="13" font-weight="bold" fill="#BAE6FD">${escapeXml(clampText(sourceLabel, 24, "..."))}</text>`,
    `<rect x="32" y="114" width="286" height="66" rx="14" fill="#0F172A" fill-opacity="0.82" stroke="#1E293B" stroke-width="1.5"/>`,
    `<text x="52" y="138" font-family="${FONT}" font-size="12" font-weight="bold" fill="#38BDF8">POTENSI HUJAN</text>`,
    `<text x="52" y="166" font-family="${FONT}" font-size="22" font-weight="bold" fill="#F8FAFC">${String(rainCount)} / ${String(summaries.length)} kota</text>`,
    `<rect x="337" y="114" width="286" height="66" rx="14" fill="#0F172A" fill-opacity="0.82" stroke="#1E293B" stroke-width="1.5"/>`,
    `<text x="357" y="138" font-family="${FONT}" font-size="12" font-weight="bold" fill="#FB923C">TERPANAS</text>`,
    `<text x="357" y="166" font-family="${FONT}" font-size="22" font-weight="bold" fill="#F8FAFC">${escapeXml(clampText(hottest.locationName, 12, "..."))} ${String(hottest.maxTempC)}°C</text>`,
    `<rect x="642" y="114" width="286" height="66" rx="14" fill="#0F172A" fill-opacity="0.82" stroke="#1E293B" stroke-width="1.5"/>`,
    `<text x="662" y="138" font-family="${FONT}" font-size="12" font-weight="bold" fill="#34D399">TERDINGIN</text>`,
    `<text x="662" y="166" font-family="${FONT}" font-size="22" font-weight="bold" fill="#F8FAFC">${escapeXml(clampText(coldest.locationName, 12, "..."))} ${String(coldest.minTempC)}°C</text>`,
    cardsSvg,
    `<line x1="32" y1="${String(height - footerH)}" x2="${String(width - 32)}" y2="${String(height - footerH)}" stroke="#1E293B" stroke-width="1.5"/>`,
    `<text x="32" y="${String(height - 23)}" font-family="${FONT}" font-size="13" fill="#94A3B8">${escapeXml(clampText(footerText, 78, "..."))}</text>`,
    `<text x="${String(width - 32)}" y="${String(height - 23)}" text-anchor="end" font-family="${FONT}" font-size="12" font-weight="bold" fill="#64748B">MINJIBOT x BMKG | bmkg.go.id</text>`,
    `</svg>`,
  ].join("\n");

  return { svg, width, height };
}

export function buildSingleCityWeatherCardSvg(summary: DailyWeatherSummary): {
  svg: string;
  width: number;
  height: number;
} {
  const width = 880;
  const height = 470;
  const theme = getConditionTheme(summary.dominantCondition);
  const rainWindow = extractRainWindow(summary.slots);
  const slots = summary.slots.slice(0, 6);
  const slotW = slots.length > 0 ? Math.floor((816 - (slots.length - 1) * 12) / slots.length) : 120;

  const slotCards = slots
    .map((s, idx) => {
      const st = getConditionTheme(s.condition);
      const sx = 32 + idx * (slotW + 12);
      const sy = 258;
      return [
        `<rect x="${String(sx)}" y="${String(sy)}" width="${String(slotW)}" height="132" rx="14" fill="#0F172A" fill-opacity="0.86" stroke="#1E293B" stroke-width="1.5"/>`,
        `<rect x="${String(sx + 12)}" y="${String(sy)}" width="${String(slotW - 24)}" height="3" rx="1.5" fill="${st.accent}"/>`,
        `<text x="${String(sx + slotW / 2)}" y="${String(sy + 28)}" text-anchor="middle" font-family="${FONT}" font-size="14" font-weight="bold" fill="#94A3B8">${escapeXml(s.timeLabel)}</text>`,
        renderWeatherIcon(st.kind, sx + slotW / 2, sy + 60, 1.0),
        `<text x="${String(sx + slotW / 2)}" y="${String(sy + 96)}" text-anchor="middle" font-family="${FONT}" font-size="22" font-weight="bold" fill="#FFFFFF">${String(Math.round(s.tempC))}°C</text>`,
        `<text x="${String(sx + slotW / 2)}" y="${String(sy + 118)}" text-anchor="middle" font-family="${FONT}" font-size="11" fill="#CBD5E1">${escapeXml(clampText(s.condition, 14, "..."))}</text>`,
      ].join("");
    })
    .join("\n");

  const srcBadge = summary.source === "BMKG" ? "SUMBER: BMKG" : "FALLBACK: OPEN-METEO";
  const svg = [
    `<svg width="${String(width)}" height="${String(height)}" xmlns="http://www.w3.org/2000/svg">`,
    `<defs>`,
    `<linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">`,
    `<stop offset="0%" stop-color="#060B17"/>`,
    `<stop offset="60%" stop-color="#0F172A"/>`,
    `<stop offset="100%" stop-color="#1E293B"/>`,
    `</linearGradient>`,
    `<linearGradient id="accent" x1="0%" y1="0%" x2="100%" y2="0%">`,
    `<stop offset="0%" stop-color="${theme.accent}"/>`,
    `<stop offset="100%" stop-color="#818CF8"/>`,
    `</linearGradient>`,
    `<radialGradient id="heroGlow" cx="50%" cy="50%" r="50%">`,
    `<stop offset="0%" stop-color="${theme.accent}" stop-opacity="0.22"/>`,
    `<stop offset="100%" stop-color="${theme.accent}" stop-opacity="0"/>`,
    `</radialGradient>`,
    `</defs>`,
    `<rect width="${String(width)}" height="${String(height)}" fill="url(#bg)"/>`,
    `<circle cx="800" cy="60" r="250" fill="url(#heroGlow)"/>`,
    `<rect x="0" y="0" width="${String(width)}" height="6" fill="url(#accent)"/>`,
    renderWeatherIcon(theme.kind, 72, 74, 1.8),
    `<text x="122" y="64" font-family="${FONT}" font-size="34" font-weight="bold" fill="#FFFFFF">${escapeXml(clampText(summary.locationName, 22, "..."))}</text>`,
    `<text x="122" y="92" font-family="${FONT}" font-size="16" fill="#94A3B8">${escapeXml(clampText(summary.province, 28, "..."))} | ${escapeXml(summary.targetDateLabel)}</text>`,
    `<rect x="642" y="34" width="206" height="32" rx="16" fill="#0F172A" stroke="#38BDF8" stroke-opacity="0.55" stroke-width="1.5"/>`,
    `<text x="745" y="55" text-anchor="middle" font-family="${FONT}" font-size="12" font-weight="bold" fill="#BAE6FD">${srcBadge}</text>`,
    `<text x="848" y="106" text-anchor="end" font-family="${FONT}" font-size="38" font-weight="bold" fill="#FFFFFF">${String(summary.minTempC)}°-${String(summary.maxTempC)}°C</text>`,
    `<rect x="32" y="136" width="260" height="92" rx="14" fill="#0F172A" fill-opacity="0.86" stroke="#1E293B" stroke-width="1.5"/>`,
    `<text x="52" y="164" font-family="${FONT}" font-size="12" font-weight="bold" fill="${theme.accent}">KONDISI DOMINAN</text>`,
    `<text x="52" y="196" font-family="${FONT}" font-size="22" font-weight="bold" fill="#F8FAFC">${escapeXml(clampText(summary.dominantCondition, 17, "..."))}</text>`,
    `<text x="52" y="216" font-family="${FONT}" font-size="12" fill="#94A3B8">${rainWindow ? `Rawan hujan: ${escapeXml(rainWindow)}` : "Tidak ada slot hujan utama"}</text>`,
    `<rect x="310" y="136" width="260" height="92" rx="14" fill="#0F172A" fill-opacity="0.86" stroke="#1E293B" stroke-width="1.5"/>`,
    `<text x="330" y="164" font-family="${FONT}" font-size="12" font-weight="bold" fill="#38BDF8">KELEMBAPAN RATA-RATA</text>`,
    `<text x="330" y="198" font-family="${FONT}" font-size="28" font-weight="bold" fill="#F8FAFC">${String(summary.avgHumidityPct)}%</text>`,
    `<text x="330" y="216" font-family="${FONT}" font-size="12" fill="#94A3B8">Prakiraan harian</text>`,
    `<rect x="588" y="136" width="260" height="92" rx="14" fill="#0F172A" fill-opacity="0.86" stroke="#1E293B" stroke-width="1.5"/>`,
    `<text x="608" y="164" font-family="${FONT}" font-size="12" font-weight="bold" fill="#34D399">ANGIN MAKSIMUM</text>`,
    `<text x="608" y="198" font-family="${FONT}" font-size="28" font-weight="bold" fill="#F8FAFC">${String(summary.maxWindKmh)} km/j</text>`,
    `<text x="608" y="216" font-family="${FONT}" font-size="12" fill="#94A3B8">Kecepatan puncak</text>`,
    slotCards,
    `<line x1="32" y1="414" x2="848" y2="414" stroke="#1E293B" stroke-width="1.5"/>`,
    `<text x="32" y="444" font-family="${FONT}" font-size="13" fill="#94A3B8">Cek peta peringatan aktif: nowcasting.bmkg.go.id</text>`,
    `<text x="848" y="444" text-anchor="end" font-family="${FONT}" font-size="12" font-weight="bold" fill="#64748B">MINJIBOT x BMKG | bmkg.go.id</text>`,
    `</svg>`,
  ].join("\n");

  return { svg, width, height };
}
