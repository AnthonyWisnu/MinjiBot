import type { Prisma } from "@prisma/client";

import { prisma } from "../../repositories/prismaClient";
import { syncGlobalFlashWeatherFromState } from "./groupFlashEvent.cache";
import { syncGlobalXpEventFromState } from "./groupXpEvent.cache";

export type GlobalEventSectionKey = "flashWeather" | "xpEvent";

export interface GlobalEventStateDb {
  seasonState?: {
    findUnique(args: { where: { id: string } }): Promise<{ globalEventState: Prisma.JsonValue | null } | null>;
    upsert(args: {
      where: { id: string };
      create: { id: string; startedAt: Date; globalEventState?: Prisma.InputJsonValue };
      update: { globalEventState?: Prisma.InputJsonValue };
    }): Promise<unknown>;
  };
}

const GLOBAL_SEASON_ID = "global";
const SYNC_TTL_MS = 30_000;
let lastSyncedAtMs = 0;
let inflightSync: Promise<void> | null = null;

export function extractGlobalEventStateObject(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }
  return { ...(raw as Record<string, unknown>) };
}

export async function readGlobalEventState(
  db: GlobalEventStateDb = prisma,
): Promise<Record<string, unknown>> {
  const row = await db.seasonState?.findUnique({ where: { id: GLOBAL_SEASON_ID } });
  return extractGlobalEventStateObject(row?.globalEventState);
}

export async function writeGlobalEventSection(
  sectionKey: GlobalEventSectionKey,
  value: Prisma.InputJsonValue | null,
  db: GlobalEventStateDb = prisma,
  now: Date = new Date(),
): Promise<Record<string, unknown>> {
  const current = await readGlobalEventState(db);
  if (value === null) {
    Reflect.deleteProperty(current, sectionKey);
  } else {
    current[sectionKey] = value;
  }
  const payload = current as Prisma.InputJsonValue;
  await db.seasonState?.upsert({
    where: { id: GLOBAL_SEASON_ID },
    create: { id: GLOBAL_SEASON_ID, startedAt: now, globalEventState: payload },
    update: { globalEventState: payload },
  });
  lastSyncedAtMs = now.getTime();
  return current;
}

export async function syncGlobalEventStateNow(
  db: GlobalEventStateDb = prisma,
  nowMs: number = Date.now(),
): Promise<void> {
  const state = await readGlobalEventState(db);
  syncGlobalFlashWeatherFromState(state, nowMs);
  syncGlobalXpEventFromState(state, nowMs);
  lastSyncedAtMs = nowMs;
}

export function syncGlobalEventStateIfStale(nowMs: number = Date.now()): void {
  if (nowMs - lastSyncedAtMs < SYNC_TTL_MS || inflightSync) return;
  inflightSync = syncGlobalEventStateNow(prisma, nowMs)
    .catch(() => undefined)
    .finally(() => {
      inflightSync = null;
    });
}

export function clearGlobalEventSyncCache(): void {
  lastSyncedAtMs = 0;
  inflightSync = null;
}
