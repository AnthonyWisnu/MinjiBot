import {
  BufferJSON,
  DEFAULT_CONNECTION_CONFIG,
  type SignalDataSet,
  type SignalDataTypeMap,
  type SignalKeyStore,
  type SignalRepositoryWithLIDStore,
} from "@whiskeysockets/baileys";
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import { logger } from "../config/logger";

export const MAX_STORED_SIGNAL_SESSIONS = 40;
export const MAX_OPEN_SIGNAL_SESSIONS = 4;
export const OVERSIZED_SESSION_FILE_BYTES = 128 * 1024;

const INJECT_STORM_WINDOW_MS = 60_000;
const INJECT_STORM_MAX_SAME_REG = 4;
const MAX_TRACKED_INJECT_JIDS = 500;

interface SessionEntryLike {
  indexInfo?: {
    closed?: unknown;
    used?: unknown;
    created?: unknown;
  };
}

interface SessionRecordLike {
  _sessions?: Record<string, SessionEntryLike>;
  version?: unknown;
}

interface InjectBurstState {
  regId: number;
  windowStart: number;
  count: number;
  warned: boolean;
}

export type MakeSignalRepositoryFn = typeof DEFAULT_CONNECTION_CONFIG.makeSignalRepository;

function toFiniteTimestamp(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Memangkas jumlah entri `_sessions` pada satu SessionRecord Signal agar tidak
 * membengkak ribuan entri akibat `SessionBuilder.initOutgoing()` tanpa cleanup.
 */
export function pruneSerializedSessionRecord<T>(
  raw: T,
  maxTotalSessions: number = MAX_STORED_SIGNAL_SESSIONS,
  maxOpenSessions: number = MAX_OPEN_SIGNAL_SESSIONS,
): { value: T; removedCount: number } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { value: raw, removedCount: 0 };
  }

  const record = raw as SessionRecordLike;
  if (!record._sessions || typeof record._sessions !== "object" || Array.isArray(record._sessions)) {
    return { value: raw, removedCount: 0 };
  }

  const entries = Object.entries(record._sessions);
  const safeMaxTotal = Math.max(1, Math.floor(maxTotalSessions));
  const safeMaxOpen = Math.max(1, Math.min(safeMaxTotal, Math.floor(maxOpenSessions)));
  if (entries.length <= safeMaxTotal) {
    return { value: raw, removedCount: 0 };
  }

  const openEntries: [string, SessionEntryLike][] = [];
  const closedEntries: [string, SessionEntryLike][] = [];

  for (const entry of entries) {
    const closedVal = entry[1].indexInfo?.closed;
    if (closedVal === -1 || closedVal === undefined) {
      openEntries.push(entry);
    } else {
      closedEntries.push(entry);
    }
  }

  const scoreRecency = (entry: SessionEntryLike): number =>
    Math.max(
      toFiniteTimestamp(entry.indexInfo?.closed),
      toFiniteTimestamp(entry.indexInfo?.used),
      toFiniteTimestamp(entry.indexInfo?.created),
    );

  openEntries.sort((a, b) => scoreRecency(b[1]) - scoreRecency(a[1]));
  closedEntries.sort((a, b) => scoreRecency(b[1]) - scoreRecency(a[1]));

  const keptOpen = openEntries.slice(0, safeMaxOpen);
  const closedBudget = Math.max(0, safeMaxTotal - keptOpen.length);
  const keptClosed = closedEntries.slice(0, closedBudget);

  const nextSessions: Record<string, SessionEntryLike> = {};
  for (const [k, v] of keptOpen) {
    nextSessions[k] = v;
  }
  for (const [k, v] of keptClosed) {
    nextSessions[k] = v;
  }

  const removedCount = entries.length - Object.keys(nextSessions).length;
  return {
    value: { ...(record as object), _sessions: nextSessions } as T,
    removedCount,
  };
}

/**
 * Membersihkan file `session-*.json` yang telanjur membengkak di disk sebelum
 * Baileys membuka koneksi agar `offlineNodeProcessor` tidak macet CPU.
 */
export async function pruneOversizedSessionFiles(
  sessionDir: string,
  maxFileBytes: number = OVERSIZED_SESSION_FILE_BYTES,
  maxTotalSessions: number = MAX_STORED_SIGNAL_SESSIONS,
): Promise<number> {
  let fileNames: string[];
  try {
    fileNames = await readdir(sessionDir);
  } catch {
    return 0;
  }

  let totalPrunedFiles = 0;
  for (const fileName of fileNames) {
    if (!fileName.startsWith("session-") || !fileName.endsWith(".json")) continue;

    const fullPath = path.join(sessionDir, fileName);
    try {
      const info = await stat(fullPath);
      if (!info.isFile() || info.size <= maxFileBytes) continue;

      const rawText = await readFile(fullPath, "utf8");
      const parsed: unknown = JSON.parse(rawText, BufferJSON.reviver);
      const { value, removedCount } = pruneSerializedSessionRecord(parsed, maxTotalSessions);
      if (removedCount <= 0) continue;

      const serialized = JSON.stringify(value, BufferJSON.replacer);
      await writeFile(fullPath, serialized, "utf8");
      totalPrunedFiles++;
      logger.warn(
        {
          fileName,
          removedSessions: removedCount,
          bytesBefore: info.size,
          bytesAfter: Buffer.byteLength(serialized, "utf8"),
        },
        "Memangkas file sesi Signal Baileys yang membengkak",
      );
    } catch (error: unknown) {
      logger.warn({ err: error, fileName }, "Gagal memeriksa file sesi Signal berukuran besar");
    }
  }

  return totalPrunedFiles;
}

/**
 * Membungkus SignalKeyStore agar setiap operasi baca/tulis `session` selalu
 * menjaga batas maksimum entri `_sessions`.
 */
export function wrapAuthKeysWithSessionPruner(
  keys: SignalKeyStore,
  maxTotalSessions: number = MAX_STORED_SIGNAL_SESSIONS,
): SignalKeyStore {
  return {
    get: async <T extends keyof SignalDataTypeMap>(type: T, ids: string[]) => {
      const result = await keys.get(type, ids);
      if (type !== "session") {
        return result;
      }

      const prunedResult = { ...result } as Record<string, unknown>;
      for (const [id, entry] of Object.entries(prunedResult)) {
        if (!entry) continue;
        const { value } = pruneSerializedSessionRecord(entry, maxTotalSessions);
        prunedResult[id] = value;
      }
      return prunedResult as Record<string, SignalDataTypeMap[T]>;
    },
    set: async (data: SignalDataSet) => {
      const sessionMap = data.session;
      if (!sessionMap) {
        await keys.set(data);
        return;
      }

      const prunedSessions: Record<string, SignalDataTypeMap["session"] | null> = {};
      for (const [id, entry] of Object.entries(sessionMap)) {
        if (!entry) {
          prunedSessions[id] = null;
          continue;
        }
        prunedSessions[id] = pruneSerializedSessionRecord(entry, maxTotalSessions).value;
      }

      await keys.set({ ...data, session: prunedSessions });
    },
    ...(keys.clear ? { clear: () => keys.clear?.() ?? Promise.resolve() } : {}),
  };
}

/**
 * Membungkus `makeSignalRepository` untuk meredam badai `injectE2ESession`
 * berulang pada perangkat & registrationId yang sama dalam waktu singkat.
 */
export function createGuardedSignalRepository(
  baseFactory: MakeSignalRepositoryFn = DEFAULT_CONNECTION_CONFIG.makeSignalRepository,
  nowFn: () => number = () => Date.now(),
): MakeSignalRepositoryFn {
  const burstMap = new Map<string, InjectBurstState>();

  const pruneBurstMap = (nowMs: number): void => {
    if (burstMap.size <= MAX_TRACKED_INJECT_JIDS) return;
    for (const [key, entry] of burstMap) {
      if (nowMs - entry.windowStart >= INJECT_STORM_WINDOW_MS || burstMap.size > MAX_TRACKED_INJECT_JIDS) {
        burstMap.delete(key);
      }
      if (burstMap.size <= Math.floor(MAX_TRACKED_INJECT_JIDS * 0.75)) break;
    }
  };

  return (
    auth: Parameters<MakeSignalRepositoryFn>[0],
    baileysLogger: Parameters<MakeSignalRepositoryFn>[1],
    pnToLIDFunc: Parameters<MakeSignalRepositoryFn>[2],
  ) => {
    const repo: SignalRepositoryWithLIDStore = baseFactory(auth, baileysLogger, pnToLIDFunc);
    const baseInject = repo.injectE2ESession.bind(repo);

    return {
      ...repo,
      injectE2ESession: async (input) => {
        const { jid, session } = input;
        const regId = typeof session.registrationId === "number" ? session.registrationId : 0;
        const nowMs = nowFn();

        if (regId > 0) {
          const prev = burstMap.get(jid);
          if (prev?.regId !== regId || nowMs - prev.windowStart >= INJECT_STORM_WINDOW_MS) {
            pruneBurstMap(nowMs);
            burstMap.set(jid, { regId, windowStart: nowMs, count: 1, warned: false });
          } else {
            prev.count += 1;
            if (prev.count > INJECT_STORM_MAX_SAME_REG) {
              const info = await repo.getSessionInfo(jid).catch(() => null);
              if (info?.registrationId === regId) {
                if (!prev.warned) {
                  prev.warned = true;
                  logger.warn(
                    { jid, regId, count: prev.count },
                    "Meredam pengulangan injeksi sesi E2EE identik berlebih untuk menjaga stabilitas bot",
                  );
                }
                return;
              }
              burstMap.set(jid, { regId, windowStart: nowMs, count: 1, warned: false });
            }
          }
        }

        await baseInject(input);
      },
    };
  };
}
