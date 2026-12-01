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

export const FLASH_WEATHER_MANUAL_COST = 0n;
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const SCHEDULED_DURATION_MS = 45 * 60 * 1000;
export const GLOBAL_FLASH_WEATHER_SLOTS_WIB = [12, 20] as const;

const DEFAULT_FLASH_WEATHER_SPEC: FlashWeatherSpec = {
  id: "demam_emas",
  label: "Demam Emas",
  emoji: "",
  effectDesc: "Drop material .nebang 2x dan bonus emas/berlian saat .nambang.",
};

export const FLASH_WEATHER_SPECS: readonly FlashWeatherSpec[] = [
  DEFAULT_FLASH_WEATHER_SPEC,
  {
    id: "hujan_subur",
    label: "Hujan Subur",
    emoji: "",
    effectDesc: "Hasil panen .panenladang +50% ekstra dan bonus XP bertani.",
  },
  {
    id: "boss_frenzy",
    label: "Boss Frenzy",
    emoji: "",
    effectDesc: "Damage World Boss +30% serta XP Raid Boss dan Dungeon +35%.",
  },
  {
    id: "diskon_bm",
    label: "Diskon Black Market",
    emoji: "",
    effectDesc: "Semua item Black Market (.blackmarket / .belibuff) diskon 25%.",
  },
  {
    id: "berkah_pet",
    label: "Berkah Peliharaan",
    emoji: "",
    effectDesc: "EXP .feed/.ramuan/kapsulpet dan hadiah .ekspedisipet naik +30%.",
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

export interface NextScheduledFlashWeather {
  type: FlashWeatherType;
  label: string;
  startsAt: number;
  endsAt: number;
  hourWib: number;
}

export interface PersistedFlashWeatherSection {
  active: ActiveFlashWeather | null;
  nextAutoEligibleAt: number;
  lastManualTriggerAt: number;
}

let cachedManualOverride: ActiveFlashWeather | null = null;

function resolveSpecForSlot(wibDayIndex: number, slotIndex: number): FlashWeatherSpec {
  const idx = ((wibDayIndex * GLOBAL_FLASH_WEATHER_SLOTS_WIB.length + slotIndex) % FLASH_WEATHER_SPECS.length + FLASH_WEATHER_SPECS.length) % FLASH_WEATHER_SPECS.length;
  return FLASH_WEATHER_SPECS[idx] ?? DEFAULT_FLASH_WEATHER_SPEC;
}

export function getScheduledGlobalFlashWeather(
  nowMs: number = Date.now(),
  groupJid = "global",
): ActiveFlashWeather | null {
  const wibMs = nowMs + WIB_OFFSET_MS;
  const wibDayIndex = Math.floor(wibMs / DAY_MS);
  const wibMidnightUtcMs = wibDayIndex * DAY_MS - WIB_OFFSET_MS;

  for (const [i, hour] of GLOBAL_FLASH_WEATHER_SLOTS_WIB.entries()) {
    const startsAt = wibMidnightUtcMs + hour * 3_600_000;
    const endsAt = startsAt + SCHEDULED_DURATION_MS;
    if (nowMs >= startsAt && nowMs < endsAt) {
      const spec = resolveSpecForSlot(wibDayIndex, i);
      return {
        groupJid,
        type: spec.id,
        label: spec.label,
        emoji: spec.emoji,
        effectDesc: spec.effectDesc,
        triggeredBy: "auto",
        actorJid: null,
        startedAt: startsAt,
        endsAt,
      };
    }
  }
  return null;
}

export function getNextGlobalFlashWeatherSlot(nowMs: number = Date.now()): NextScheduledFlashWeather {
  const wibMs = nowMs + WIB_OFFSET_MS;
  const wibDayIndex = Math.floor(wibMs / DAY_MS);
  for (let dayOffset = 0; dayOffset <= 1; dayOffset++) {
    const dayIdx = wibDayIndex + dayOffset;
    const midnightUtcMs = dayIdx * DAY_MS - WIB_OFFSET_MS;
    for (const [i, hour] of GLOBAL_FLASH_WEATHER_SLOTS_WIB.entries()) {
      const startsAt = midnightUtcMs + hour * 3_600_000;
      if (startsAt > nowMs) {
        const spec = resolveSpecForSlot(dayIdx, i);
        return {
          type: spec.id,
          label: spec.label,
          startsAt,
          endsAt: startsAt + SCHEDULED_DURATION_MS,
          hourWib: hour,
        };
      }
    }
  }
  return {
    type: DEFAULT_FLASH_WEATHER_SPEC.id,
    label: DEFAULT_FLASH_WEATHER_SPEC.label,
    startsAt: nowMs + 3_600_000,
    endsAt: nowMs + 3_600_000 + SCHEDULED_DURATION_MS,
    hourWib: GLOBAL_FLASH_WEATHER_SLOTS_WIB[0],
  };
}

export function parsePersistedFlashWeatherState(
  groupJid: string,
  rawSection: unknown,
): PersistedFlashWeatherSection {
  if (!rawSection || typeof rawSection !== "object" || Array.isArray(rawSection)) {
    return { active: null, nextAutoEligibleAt: 0, lastManualTriggerAt: 0 };
  }
  const rec = rawSection as Record<string, unknown>;
  const rawActive =
    rec.active && typeof rec.active === "object" && !Array.isArray(rec.active)
      ? (rec.active as Record<string, unknown>)
      : rec;
  const rawType = typeof rawActive.type === "string" ? (rawActive.type as FlashWeatherType) : null;
  const spec = rawType ? FLASH_WEATHER_MAP.get(rawType) : undefined;
  const startedAt =
    typeof rawActive.startedAt === "number" && Number.isFinite(rawActive.startedAt)
      ? Math.floor(rawActive.startedAt)
      : 0;
  const endsAt =
    typeof rawActive.endsAt === "number" && Number.isFinite(rawActive.endsAt)
      ? Math.floor(rawActive.endsAt)
      : 0;
  const active: ActiveFlashWeather | null =
    spec && endsAt > 0
      ? {
          groupJid,
          type: spec.id,
          label: spec.label,
          emoji: spec.emoji,
          effectDesc: spec.effectDesc,
          triggeredBy: rawActive.triggeredBy === "auto" ? "auto" : "manual",
          actorJid: typeof rawActive.actorJid === "string" ? rawActive.actorJid : null,
          startedAt,
          endsAt,
        }
      : null;
  return { active, nextAutoEligibleAt: 0, lastManualTriggerAt: 0 };
}

export function syncGlobalFlashWeatherFromState(
  rawGlobalState: unknown,
  nowMs: number = Date.now(),
): ActiveFlashWeather | null {
  if (!rawGlobalState || typeof rawGlobalState !== "object" || Array.isArray(rawGlobalState)) {
    cachedManualOverride = null;
    return null;
  }
  const rawSection = (rawGlobalState as Record<string, unknown>).flashWeather;
  const parsed = parsePersistedFlashWeatherState("global", rawSection);
  if (!parsed.active || parsed.active.endsAt <= nowMs) {
    cachedManualOverride = null;
    return null;
  }
  cachedManualOverride = parsed.active;
  return parsed.active;
}

export function setCachedGlobalFlashWeather(event: ActiveFlashWeather | null): void {
  cachedManualOverride = event ? { ...event } : null;
}

/** Compatibility helper for tests that inject a weather override directly. */
export function setCachedFlashWeatherSection(
  _groupJid: string,
  section: PersistedFlashWeatherSection,
): void {
  cachedManualOverride = section.active ? { ...section.active } : null;
}

export function syncFlashWeatherFromTenantState(
  groupJid: string,
  rawGroupEventState: unknown,
  nowMs: number = Date.now(),
): PersistedFlashWeatherSection {
  if (!rawGroupEventState || typeof rawGroupEventState !== "object" || Array.isArray(rawGroupEventState)) {
    return { active: getActiveFlashWeather(groupJid, nowMs), nextAutoEligibleAt: 0, lastManualTriggerAt: 0 };
  }
  const parsed = parsePersistedFlashWeatherState(
    groupJid,
    (rawGroupEventState as Record<string, unknown>).flashWeather,
  );
  if (parsed.active && parsed.active.endsAt > nowMs) {
    cachedManualOverride = parsed.active;
  }
  return {
    active: getActiveFlashWeather(groupJid, nowMs),
    nextAutoEligibleAt: 0,
    lastManualTriggerAt: 0,
  };
}

export function getActiveFlashWeather(
  groupJid: string,
  nowMs: number = Date.now(),
): ActiveFlashWeather | null {
  if (cachedManualOverride) {
    if (cachedManualOverride.endsAt > nowMs) {
      return { ...cachedManualOverride, groupJid };
    }
    cachedManualOverride = null;
  }
  return getScheduledGlobalFlashWeather(nowMs, groupJid);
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
  cachedManualOverride = null;
}

export const clearFlashWeatherCacheForTests = clearCacheForSeasonReset;
