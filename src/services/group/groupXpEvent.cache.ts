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
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

export function getWeekendXpEvent(groupJid: string, nowMs: number): ActiveGroupXpEvent | null {
  const wibDate = new Date(nowMs + WIB_OFFSET_MS);
  const wibDay = wibDate.getUTCDay();
  if (wibDay !== 0 && wibDay !== 6) return null;
  const midnight = wibDate.setUTCHours(0, 0, 0, 0) - WIB_OFFSET_MS;
  const startedAt = wibDay === 0 ? midnight - DAY_MS : midnight;
  return {
    groupJid,
    multiplier: 1.25,
    startedByJid: "system",
    startedAt,
    endsAt: startedAt + 2 * DAY_MS,
    label: "Festival Akhir Pekan",
  };
}

export function getLastXpEventActivation(raw: unknown): number {
  const section = extractGroupEventStateObject(raw);
  const at = section.lastManualTriggerAt ?? section.startedAt;
  return typeof at === "number" && Number.isSafeInteger(at) && at > 0 ? at : 0;
}

const MAX_CACHED_GROUPS = 250;
const activeXpEvents = new Map<string, ActiveGroupXpEvent>();

function evictOldestIfNeeded(): void {
  while (activeXpEvents.size > MAX_CACHED_GROUPS) {
    const oldest = activeXpEvents.keys().next().value;
    if (oldest === undefined) break;
    activeXpEvents.delete(oldest);
  }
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
    typeof rec.multiplier === "number" && Number.isFinite(rec.multiplier) && rec.multiplier >= 2
      ? Math.min(2, Math.floor(rec.multiplier))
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
      : `Happy Hour ${String(multiplier)}x XP`;

  if (multiplier < 2 || endsAt <= 0) {
    return null;
  }

  return {
    groupJid,
    multiplier,
    startedByJid,
    startedAt,
    endsAt,
    label,
  };
}

export function syncGroupXpEventFromTenantState(
  groupJid: string,
  rawGroupEventState: unknown,
  nowMs: number = Date.now(),
): ActiveGroupXpEvent | null {
  if (
    !rawGroupEventState ||
    typeof rawGroupEventState !== "object" ||
    Array.isArray(rawGroupEventState)
  ) {
    activeXpEvents.delete(groupJid);
    return null;
  }
  const rawSection = (rawGroupEventState as Record<string, unknown>).xpEvent;
  const parsed = parsePersistedXpEvent(groupJid, rawSection);
  if (!parsed || parsed.endsAt <= nowMs) {
    activeXpEvents.delete(groupJid);
    return null;
  }
  activeXpEvents.set(groupJid, parsed);
  evictOldestIfNeeded();
  return parsed;
}

export function setCachedGroupXpEvent(groupJid: string, event: ActiveGroupXpEvent | null): void {
  if (!event || event.endsAt <= 0 || event.multiplier < 2) {
    activeXpEvents.delete(groupJid);
    return;
  }
  activeXpEvents.set(groupJid, { ...event, multiplier: Math.min(2, event.multiplier) });
  evictOldestIfNeeded();
}

export function getActiveGroupXpEvent(
  groupJid: string,
  nowMs: number = Date.now(),
): ActiveGroupXpEvent | null {
  const weekend = getWeekendXpEvent(groupJid, nowMs);
  if (weekend) return weekend;
  const current = activeXpEvents.get(groupJid);
  if (!current) return null;
  if (current.endsAt <= nowMs) {
    activeXpEvents.delete(groupJid);
    return null;
  }
  return current;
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
  activeXpEvents.clear();
}

export const clearGroupXpEventCacheForTests = clearCacheForSeasonReset;
