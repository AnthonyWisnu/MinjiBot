import { extractGroupEventStateObject } from "./groupEventState.store";

export interface ActiveGroupXpEvent {
  groupJid: string;
  multiplier: number;
  startedByJid: string;
  startedAt: number;
  endsAt: number;
  label: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const WIB_OFFSET_MS = 7 * HOUR_MS;
export const DAILY_HAPPY_HOUR_START_WIB = 19;
export const DAILY_HAPPY_HOUR_END_WIB = 21;
export const DAILY_HAPPY_HOUR_MULTIPLIER = 1.5;
export const WEEKEND_XP_MULTIPLIER = 1.25;

let cachedGlobalXpOverride: ActiveGroupXpEvent | null = null;

export function getDailyHappyHourXpEvent(
  groupJid: string,
  nowMs: number,
): ActiveGroupXpEvent | null {
  const wibMs = nowMs + WIB_OFFSET_MS;
  const wibDayIndex = Math.floor(wibMs / DAY_MS);
  const midnightUtcMs = wibDayIndex * DAY_MS - WIB_OFFSET_MS;
  const startedAt = midnightUtcMs + DAILY_HAPPY_HOUR_START_WIB * HOUR_MS;
  const endsAt = midnightUtcMs + DAILY_HAPPY_HOUR_END_WIB * HOUR_MS;
  if (nowMs < startedAt || nowMs >= endsAt) return null;
  return {
    groupJid,
    multiplier: DAILY_HAPPY_HOUR_MULTIPLIER,
    startedByJid: "system",
    startedAt,
    endsAt,
    label: "Happy Hour Harian 1,5x XP",
  };
}

export function getWeekendXpEvent(groupJid: string, nowMs: number): ActiveGroupXpEvent | null {
  const wibDate = new Date(nowMs + WIB_OFFSET_MS);
  const wibDay = wibDate.getUTCDay();
  if (wibDay !== 0 && wibDay !== 6) return null;
  const midnight = wibDate.setUTCHours(0, 0, 0, 0) - WIB_OFFSET_MS;
  const startedAt = wibDay === 0 ? midnight - DAY_MS : midnight;
  return {
    groupJid,
    multiplier: WEEKEND_XP_MULTIPLIER,
    startedByJid: "system",
    startedAt,
    endsAt: startedAt + 2 * DAY_MS,
    label: "Festival Akhir Pekan 1,25x XP",
  };
}

export function getLastXpEventActivation(raw: unknown): number {
  const section = extractGroupEventStateObject(raw);
  const at = section.lastManualTriggerAt ?? section.startedAt;
  return typeof at === "number" && Number.isSafeInteger(at) && at > 0 ? at : 0;
}

export function parsePersistedXpEvent(
  groupJid: string,
  rawSection: unknown,
): ActiveGroupXpEvent | null {
  if (!rawSection || typeof rawSection !== "object" || Array.isArray(rawSection)) {
    return null;
  }
  const section = rawSection as Record<string, unknown>;
  const rec = Object.hasOwn(section, "active")
    ? extractGroupEventStateObject(section.active)
    : section;
  const multiplier =
    typeof rec.multiplier === "number" && Number.isFinite(rec.multiplier) && rec.multiplier >= 1.25
      ? Math.min(2, Number(rec.multiplier.toFixed(2)))
      : 0;
  const startedAt =
    typeof rec.startedAt === "number" && Number.isFinite(rec.startedAt) && rec.startedAt > 0
      ? Math.floor(rec.startedAt)
      : 0;
  const endsAt =
    typeof rec.endsAt === "number" && Number.isFinite(rec.endsAt) && rec.endsAt > 0
      ? Math.floor(rec.endsAt)
      : 0;
  const startedByJid = typeof rec.startedByJid === "string" ? rec.startedByJid : "";
  const label =
    typeof rec.label === "string" && rec.label.trim().length > 0
      ? rec.label.trim().slice(0, 60)
      : `Event Global ${String(multiplier)}x XP`;

  if (multiplier < 1.25 || endsAt <= 0) {
    return null;
  }

  return { groupJid, multiplier, startedByJid, startedAt, endsAt, label };
}

export function syncGlobalXpEventFromState(
  rawGlobalState: unknown,
  nowMs: number = Date.now(),
): ActiveGroupXpEvent | null {
  if (!rawGlobalState || typeof rawGlobalState !== "object" || Array.isArray(rawGlobalState)) {
    cachedGlobalXpOverride = null;
    return null;
  }
  const parsed = parsePersistedXpEvent("global", (rawGlobalState as Record<string, unknown>).xpEvent);
  if (!parsed || parsed.endsAt <= nowMs) {
    cachedGlobalXpOverride = null;
    return null;
  }
  cachedGlobalXpOverride = parsed;
  return parsed;
}

export function syncGroupXpEventFromTenantState(
  groupJid: string,
  rawGroupEventState: unknown,
  nowMs: number = Date.now(),
): ActiveGroupXpEvent | null {
  if (rawGroupEventState && typeof rawGroupEventState === "object" && !Array.isArray(rawGroupEventState)) {
    const parsed = parsePersistedXpEvent(
      groupJid,
      (rawGroupEventState as Record<string, unknown>).xpEvent,
    );
    if (parsed && parsed.endsAt > nowMs) {
      cachedGlobalXpOverride = parsed;
    }
  }
  return getActiveGroupXpEvent(groupJid, nowMs);
}

export function setCachedGroupXpEvent(_groupJid: string, event: ActiveGroupXpEvent | null): void {
  if (!event || event.endsAt <= 0 || event.multiplier < 1.25) {
    cachedGlobalXpOverride = null;
    return;
  }
  cachedGlobalXpOverride = { ...event, multiplier: Math.min(2, event.multiplier) };
}

export function getActiveGroupXpEvent(
  groupJid: string,
  nowMs: number = Date.now(),
): ActiveGroupXpEvent | null {
  if (cachedGlobalXpOverride) {
    if (cachedGlobalXpOverride.endsAt > nowMs) {
      return { ...cachedGlobalXpOverride, groupJid };
    }
    cachedGlobalXpOverride = null;
  }
  const happyHour = getDailyHappyHourXpEvent(groupJid, nowMs);
  if (happyHour) return happyHour;
  return getWeekendXpEvent(groupJid, nowMs);
}

export function getActiveGroupXpMultiplier(groupJid: string, nowMs: number = Date.now()): number {
  const active = getActiveGroupXpEvent(groupJid, nowMs);
  return active ? active.multiplier : 1;
}

export function applyGroupXpEvent(
  groupJid: string,
  baseXp: number,
  nowMs: number = Date.now(),
): number {
  if (!Number.isFinite(baseXp) || baseXp <= 0) return 0;
  const mult = getActiveGroupXpMultiplier(groupJid, nowMs);
  return Math.max(1, Math.round(baseXp * mult));
}

export function clearCacheForSeasonReset(): void {
  cachedGlobalXpOverride = null;
}

export const clearGroupXpEventCacheForTests = clearCacheForSeasonReset;
