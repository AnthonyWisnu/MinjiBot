import {
  ALL_BMKG_PROVINCES,
  BMKG_REGIONAL_PRESETS,
  DEFAULT_BMKG_JAVA_PROVINCES,
  PROVINCE_ALIAS_MAP,
} from "./bmkgRegions.catalog";

export { ALL_BMKG_PROVINCES, BMKG_REGIONAL_PRESETS, DEFAULT_BMKG_JAVA_PROVINCES };

export const BMKG_POLL_INTERVAL_MS = 3 * 60 * 1000;
export const BMKG_MAX_SEEN_WEATHER_GUIDS = 2000;
export const BMKG_MAX_SEEN_GEMPA_KEYS = 50;
export const BMKG_MAX_SEEN_TSUNAMI_KEYS = 30;
export const BMKG_MAX_SEEN_PM25_KEYS = 60;
export const BMKG_MAX_SEEN_NIGHTLY_KEYS = 14;
export const BMKG_NIGHTLY_FORECAST_HOUR_WIB = 20;
export const BMKG_NIGHTLY_FORECAST_END_HOUR_WIB = 23;
export const BMKG_MAX_CONFIGURED_PROVINCES = 38;
export const BMKG_WEATHER_MAX_AGE_MS = 6 * 60 * 60 * 1000;
export const BMKG_LEGACY_OID_RETENTION_MS = 24 * 60 * 60 * 1000;
export const BMKG_BROADCAST_DELAY_MS = 350;
export const BMKG_NOWCAST_RSS_URL = "https://www.bmkg.go.id/alerts/nowcast/id";

function normalizeProvinceToken(raw: string): string {
  return raw.toLowerCase().replace(/[.,]/g, "").replace(/\s+/g, " ").trim();
}

function canonicalizeProvinceName(raw: string): string {
  const cleaned = raw.replace(/\s+/g, " ").trim();
  const normalized = normalizeProvinceToken(cleaned);
  return Object.hasOwn(PROVINCE_ALIAS_MAP, normalized)
    ? (PROVINCE_ALIAS_MAP[normalized] ?? cleaned)
    : cleaned;
}

export function resolveEffectiveBmkgProvinces(rawJson: unknown): string[] {
  if (rawJson === null || rawJson === undefined) {
    return [...DEFAULT_BMKG_JAVA_PROVINCES];
  }
  if (!Array.isArray(rawJson)) {
    return [...DEFAULT_BMKG_JAVA_PROVINCES];
  }
  return rawJson
    .filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
    .map((entry) => canonicalizeProvinceName(entry));
}

export function formatProvinceListSummary(
  provinces: readonly string[],
  isDefaultJava = false,
): string {
  if (provinces.length === 0) {
    return "Nonaktif (hanya info gempa bumi)";
  }
  if (isDefaultJava) {
    return `${provinces.join(", ")} (Default Pulau Jawa)`;
  }
  if (provinces.length === ALL_BMKG_PROVINCES.length) {
    return `Seluruh Indonesia (${String(provinces.length)} provinsi)`;
  }
  if (provinces.length > 10) {
    return `${String(provinces.length)} provinsi (${provinces.slice(0, 5).join(", ")}, ..., ${provinces[provinces.length - 1] ?? ""})`;
  }
  return provinces.join(", ");
}

export type ParsedBmkgProvinceInput =
  | { ok: true; value: string[] | null; label: string }
  | { ok: false; message: string };

export function parseProvinceCommandInput(rawInput: string): ParsedBmkgProvinceInput {
  const trimmed = rawInput.trim();
  const lower = normalizeProvinceToken(trimmed);

  if (!trimmed) {
    return {
      ok: false,
      message: [
        "Format salah.",
        "Gunakan: .bmkg provinsi <preset pulau | nama provinsi dipisah koma | off>",
        "Preset pulau: jawa, sumatra, bali, nusra, kalimantan, sulawesi, maluku, papua, semua",
        "Contoh: .bmkg provinsi jawa, bali, sumatra, ntb, ntt",
      ].join("\n"),
    };
  }

  if (lower === "jawa" || lower === "pulau jawa" || lower === "default" || lower === "reset") {
    return {
      ok: true,
      value: null,
      label: DEFAULT_BMKG_JAVA_PROVINCES.join(", "),
    };
  }

  if (lower === "off" || lower === "mati" || lower === "none" || lower === "kosong") {
    return {
      ok: true,
      value: [],
      label: "Nonaktif (hanya info gempa bumi)",
    };
  }

  const expanded: string[] = [];
  for (const part of trimmed.split(/[,;|]/)) {
    const cleaned = part.replace(/\s+/g, " ").trim();
    if (cleaned.length < 2 || cleaned.length > 45) continue;
    const normalized = normalizeProvinceToken(cleaned);

    if (Object.hasOwn(BMKG_REGIONAL_PRESETS, normalized)) {
      const preset = BMKG_REGIONAL_PRESETS[normalized];
      if (preset) {
        expanded.push(...preset);
        continue;
      }
    }
    expanded.push(canonicalizeProvinceName(cleaned));
  }

  const unique = [...new Set(expanded)].slice(0, BMKG_MAX_CONFIGURED_PROVINCES);
  if (unique.length === 0) {
    return {
      ok: false,
      message:
        "Nama provinsi/pulau tidak valid. Contoh: .bmkg provinsi jawa, bali, sumatra, ntb, ntt",
    };
  }

  return {
    ok: true,
    value: unique,
    label: formatProvinceListSummary(unique),
  };
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function expandProvinceMatchAliases(province: string): string[] {
  const normalized = normalizeProvinceToken(province);
  if (normalized === "di yogyakarta" || normalized === "yogyakarta" || normalized === "diy") {
    return ["di yogyakarta", "yogyakarta", "daerah istimewa yogyakarta", "diy"];
  }
  if (normalized === "dki jakarta" || normalized === "jakarta" || normalized === "dki") {
    return ["dki jakarta", "jakarta"];
  }
  if (normalized === "kepulauan riau" || normalized === "kep riau" || normalized === "kepri") {
    return ["kepulauan riau", "kep riau", "kepri"];
  }
  if (
    normalized === "kepulauan bangka belitung" ||
    normalized === "kep bangka belitung" ||
    normalized === "bangka belitung" ||
    normalized === "babel"
  ) {
    return ["kepulauan bangka belitung", "kep bangka belitung", "bangka belitung", "babel"];
  }
  if (normalized.startsWith("sumatera ")) {
    return [normalized, normalized.replace(/^sumatera /, "sumatra ")];
  }
  if (normalized.startsWith("sumatra ")) {
    return [normalized, normalized.replace(/^sumatra /, "sumatera ")];
  }
  return [normalized];
}

const AMBIGUOUS_LONG_SIBLINGS: Record<string, readonly string[]> = {
  riau: ["kepulauan riau", "kep riau"],
  maluku: ["maluku utara"],
  papua: ["papua barat daya", "papua barat", "papua selatan", "papua tengah", "papua pegunungan"],
};

function matchesWordBoundary(hay: string, alias: string): boolean {
  const regex = new RegExp(`(?:^|\\s)${escapeRegExp(alias)}(?:$|\\s)`, "i");
  return regex.test(hay);
}

export function matchesAnyBmkgProvince(
  alertProvinceOrTitle: string,
  configuredProvinces: readonly string[],
): boolean {
  if (configuredProvinces.length === 0) return false;
  const hay = normalizeProvinceToken(alertProvinceOrTitle);
  if (!hay) return false;

  for (const province of configuredProvinces) {
    const aliases = expandProvinceMatchAliases(province);
    for (const alias of aliases) {
      if (alias.length === 0 || !matchesWordBoundary(hay, alias)) {
        continue;
      }
      const longerSiblings = Object.hasOwn(AMBIGUOUS_LONG_SIBLINGS, alias)
        ? AMBIGUOUS_LONG_SIBLINGS[alias]
        : undefined;
      if (longerSiblings?.some((sibling) => matchesWordBoundary(hay, sibling))) {
        continue;
      }
      return true;
    }
  }
  return false;
}
