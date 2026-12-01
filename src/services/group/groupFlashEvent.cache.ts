export type FlashWeatherType =
  | "demam_emas"
  | "hujan_subur"
  | "boss_frenzy"
  | "diskon_bm"
  | "berkah_pet";

export interface FlashWeatherSpec {
  id: FlashWeatherType;
  label: string;
  emoji: string;
  effectDesc: string;
}

export const FLASH_WEATHER_MANUAL_COST = 10_000_000n;

export const FLASH_WEATHER_SPECS: readonly FlashWeatherSpec[] = [
  {
    id: "demam_emas",
    label: "Demam Emas",
    emoji: "",
    effectDesc: "Drop material .nebang 2x & bonus emas/berlian saat .nambang!",
  },
  {
    id: "hujan_subur",
    label: "Hujan Subur",
    emoji: "",
    effectDesc: "Hasil panen .panenladang +50% ekstra & bonus XP bertani!",
  },
  {
    id: "boss_frenzy",
    label: "Boss Frenzy",
    emoji: "",
    effectDesc: "Damage World Boss +30% serta XP Raid Boss & Dungeon +35%!",
  },
  {
    id: "diskon_bm",
    label: "Diskon Black Market",
    emoji: "",
    effectDesc: "Semua item Black Market (.blackmarket / .belibuff) diskon 25%!",
  },
  {
    id: "berkah_pet",
    label: "Berkah Peliharaan",
    emoji: "",
    effectDesc: "EXP .feed/.ramuan/kapsulpet & hadiah .ekspedisipet naik +30%!",
  },
] as const;

export const FLASH_WEATHER_MAP = new Map<FlashWeatherType, FlashWeatherSpec>(
  FLASH_WEATHER_SPECS.map((spec) => [spec.id, spec]),
);

export function normalizeFlashWeatherType(raw: string | undefined): FlashWeatherType | null {
  const val = (raw ?? "").trim().toLowerCase().replace(/[\s_-]+/g, "");
  if (val === "demamemas" || val === "emas" || val === "tambang") return "demam_emas";
  if (val === "hujansubur" || val === "hujan" || val === "subur" || val === "ladang") {
    return "hujan_subur";
  }
  if (val === "bossfrenzy" || val === "frenzy" || val === "boss") return "boss_frenzy";
  if (val === "diskonbm" || val === "blackmarket" || val === "diskon" || val === "bm") {
    return "diskon_bm";
  }
  if (val === "berkahpet" || val === "pet" || val === "peliharaan") return "berkah_pet";
  return null;
}

export interface ActiveFlashWeather {
  groupJid: string;
  type: FlashWeatherType;
  label: string;
  emoji: string;
  effectDesc: string;
  triggeredBy: "auto" | "manual";
  actorJid: string | null;
  startedAt: number;
  endsAt: number;
}

export interface PersistedFlashWeatherSection {
  active: ActiveFlashWeather | null;
  nextAutoEligibleAt: number;
  lastManualTriggerAt: number;
}

const MAX_CACHED_GROUPS = 250;
const cachedSections = new Map<string, PersistedFlashWeatherSection>();

function evictOldestIfNeeded(): void {
  while (cachedSections.size > MAX_CACHED_GROUPS) {
    const oldest = cachedSections.keys().next().value;
    if (oldest === undefined) break;
    cachedSections.delete(oldest);
  }
}

export function parsePersistedFlashWeatherState(
  groupJid: string,
  rawSection: unknown,
): PersistedFlashWeatherSection {
  if (!rawSection || typeof rawSection !== "object" || Array.isArray(rawSection)) {
    return { active: null, nextAutoEligibleAt: 0, lastManualTriggerAt: 0 };
  }
  const rec = rawSection as Record<string, unknown>;
  const nextAutoEligibleAt =
    typeof rec.nextAutoEligibleAt === "number" && Number.isFinite(rec.nextAutoEligibleAt)
      ? Math.max(0, Math.floor(rec.nextAutoEligibleAt))
      : 0;
  const lastManualTriggerAt =
    typeof rec.lastManualTriggerAt === "number" && Number.isFinite(rec.lastManualTriggerAt)
      ? Math.max(0, Math.floor(rec.lastManualTriggerAt))
      : 0;

  let active: ActiveFlashWeather | null = null;
  if (rec.active && typeof rec.active === "object" && !Array.isArray(rec.active)) {
    const act = rec.active as Record<string, unknown>;
    const rawType = typeof act.type === "string" ? (act.type as FlashWeatherType) : null;
    const spec = rawType ? FLASH_WEATHER_MAP.get(rawType) : undefined;
    const startedAt =
      typeof act.startedAt === "number" && Number.isFinite(act.startedAt)
        ? Math.floor(act.startedAt)
        : 0;
    const endsAt =
      typeof act.endsAt === "number" && Number.isFinite(act.endsAt)
        ? Math.floor(act.endsAt)
        : 0;
    if (spec && endsAt > 0) {
      active = {
        groupJid,
        type: spec.id,
        label: spec.label,
        emoji: spec.emoji,
        effectDesc: spec.effectDesc,
        triggeredBy: act.triggeredBy === "manual" ? "manual" : "auto",
        actorJid: typeof act.actorJid === "string" ? act.actorJid : null,
        startedAt,
        endsAt,
      };
    }
  }

  return { active, nextAutoEligibleAt, lastManualTriggerAt };
}

export function syncFlashWeatherFromTenantState(
  groupJid: string,
  rawGroupEventState: unknown,
  nowMs: number = Date.now(),
): PersistedFlashWeatherSection {
  if (
    !rawGroupEventState ||
    typeof rawGroupEventState !== "object" ||
    Array.isArray(rawGroupEventState)
  ) {
    const empty: PersistedFlashWeatherSection = {
      active: null,
      nextAutoEligibleAt: 0,
      lastManualTriggerAt: 0,
    };
    cachedSections.set(groupJid, empty);
    evictOldestIfNeeded();
    return empty;
  }

  const rawSection = (rawGroupEventState as Record<string, unknown>).flashWeather;
  const parsed = parsePersistedFlashWeatherState(groupJid, rawSection);
  if (parsed.active && parsed.active.endsAt <= nowMs) {
    parsed.active = null;
  }
  cachedSections.set(groupJid, parsed);
  evictOldestIfNeeded();
  return parsed;
}

export function setCachedFlashWeatherSection(
  groupJid: string,
  section: PersistedFlashWeatherSection,
): void {
  cachedSections.set(groupJid, {
    active: section.active ? { ...section.active } : null,
    nextAutoEligibleAt: section.nextAutoEligibleAt,
    lastManualTriggerAt: section.lastManualTriggerAt,
  });
  evictOldestIfNeeded();
}

export function getCachedFlashWeatherSection(groupJid: string): PersistedFlashWeatherSection | null {
  return cachedSections.get(groupJid) ?? null;
}

export function getActiveFlashWeather(
  groupJid: string,
  nowMs: number = Date.now(),
): ActiveFlashWeather | null {
  const section = cachedSections.get(groupJid);
  if (!section?.active) return null;
  if (section.active.endsAt <= nowMs) {
    section.active = null;
    return null;
  }
  return section.active;
}

export function isFlashWeatherActive(
  groupJid: string,
  type: FlashWeatherType,
  nowMs: number = Date.now(),
): boolean {
  const active = getActiveFlashWeather(groupJid, nowMs);
  return active?.type === type;
}

export function clearCacheForSeasonReset(): void {
  cachedSections.clear();
}

export const clearFlashWeatherCacheForTests = clearCacheForSeasonReset;
