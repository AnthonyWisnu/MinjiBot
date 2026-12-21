export const DEFAULT_BMKG_JAVA_PROVINCES = [
  "Banten",
  "DKI Jakarta",
  "Jawa Barat",
  "Jawa Tengah",
  "DI Yogyakarta",
  "Jawa Timur",
] as const;

export const BMKG_POLL_INTERVAL_MS = 3 * 60 * 1000;
export const BMKG_MAX_SEEN_WEATHER_GUIDS = 150;
export const BMKG_WEATHER_MAX_AGE_MS = 6 * 60 * 60 * 1000;
export const BMKG_BROADCAST_DELAY_MS = 350;
export const BMKG_NOWCAST_RSS_URL = "https://www.bmkg.go.id/alerts/nowcast/id";

const PROVINCE_ALIAS_MAP: Record<string, string> = {
  banten: "Banten",
  jakarta: "DKI Jakarta",
  dki: "DKI Jakarta",
  "dki jakarta": "DKI Jakarta",
  jabar: "Jawa Barat",
  "jawa barat": "Jawa Barat",
  jateng: "Jawa Tengah",
  "jawa tengah": "Jawa Tengah",
  jogja: "DI Yogyakarta",
  yogyakarta: "DI Yogyakarta",
  diy: "DI Yogyakarta",
  "di yogyakarta": "DI Yogyakarta",
  "d.i. yogyakarta": "DI Yogyakarta",
  "daerah istimewa yogyakarta": "DI Yogyakarta",
  jatim: "Jawa Timur",
  "jawa timur": "Jawa Timur",
  bali: "Bali",
  ntb: "Nusa Tenggara Barat",
  ntt: "Nusa Tenggara Timur",
  sumut: "Sumatera Utara",
  sumbar: "Sumatera Barat",
  sumsel: "Sumatera Selatan",
  kalbar: "Kalimantan Barat",
  kalteng: "Kalimantan Tengah",
  kalsel: "Kalimantan Selatan",
  kaltim: "Kalimantan Timur",
  kaltara: "Kalimantan Utara",
  sulsel: "Sulawesi Selatan",
  sulteng: "Sulawesi Tengah",
  sulut: "Sulawesi Utara",
  sultra: "Sulawesi Tenggara",
  lampung: "Lampung",
  riau: "Riau",
  jambi: "Jambi",
  bengkulu: "Bengkulu",
  aceh: "Aceh",
  maluku: "Maluku",
  papua: "Papua",
};

function normalizeProvinceToken(raw: string): string {
  return raw.toLowerCase().replace(/[.,]/g, "").replace(/\s+/g, " ").trim();
}

function canonicalizeProvinceName(raw: string): string {
  const cleaned = raw.replace(/\s+/g, " ").trim();
  const normalized = normalizeProvinceToken(cleaned);
  return PROVINCE_ALIAS_MAP[normalized] ?? cleaned;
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

export type ParsedBmkgProvinceInput =
  | { ok: true; value: string[] | null; label: string }
  | { ok: false; message: string };

export function parseProvinceCommandInput(rawInput: string): ParsedBmkgProvinceInput {
  const trimmed = rawInput.trim();
  const lower = trimmed.toLowerCase();

  if (!trimmed) {
    return {
      ok: false,
      message:
        "Format salah.\nGunakan: .bmkg provinsi <jawa | off | nama provinsi dipisah koma>\nContoh: .bmkg provinsi jatim, jateng",
    };
  }

  if (lower === "jawa" || lower === "default" || lower === "reset") {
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

  const rawItems = trimmed
    .split(/[,;|]/)
    .map((part) => canonicalizeProvinceName(part))
    .filter((part) => part.length >= 2 && part.length <= 45);

  const unique = [...new Set(rawItems)].slice(0, 12);
  if (unique.length === 0) {
    return {
      ok: false,
      message: "Nama provinsi tidak valid. Contoh: .bmkg provinsi Jawa Timur, Jawa Barat",
    };
  }

  return {
    ok: true,
    value: unique,
    label: unique.join(", "),
  };
}

function expandProvinceMatchAliases(province: string): string[] {
  const normalized = normalizeProvinceToken(province);
  if (normalized === "di yogyakarta" || normalized === "yogyakarta" || normalized === "diy") {
    return ["di yogyakarta", "yogyakarta", "daerah istimewa yogyakarta", "diy"];
  }
  if (normalized === "dki jakarta" || normalized === "jakarta" || normalized === "dki") {
    return ["dki jakarta", "jakarta"];
  }
  return [normalized];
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
      if (alias.length > 0 && hay.includes(alias)) {
        return true;
      }
    }
  }
  return false;
}
