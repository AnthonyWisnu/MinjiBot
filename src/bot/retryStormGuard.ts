import type { CacheStore } from "@whiskeysockets/baileys";

import { logger } from "../config/logger";

const RETRY_KEY_TTL_MS = 60 * 60 * 1000; // 1 jam (mengikuti DEFAULT_CACHE_TTLS.MSG_RETRY)
const MAX_RETRY_CACHE_KEYS = 5_000;
const RETRY_BURST_WINDOW_MS = 60_000;
const MAX_RETRIES_PER_PARTICIPANT_PER_WINDOW = 8;
const MAX_PARTICIPANT_BURST_ENTRIES = 1_000;
const SUPPRESSED_RETRY_COUNT = 999;

interface CachedRetryValue {
  value: unknown;
  expiresAt: number;
}

interface ParticipantBurstState {
  windowStart: number;
  count: number;
  warned: boolean;
}

function extractParticipantFromRetryKey(key: string): string {
  const sep = key.indexOf(":");
  if (sep < 0) return "";
  const participant = key.slice(sep + 1);
  return participant.includes("@") ? participant : "";
}

/**
 * Cache hitungan retry pesan Baileys dengan peredam badai per perangkat
 * agar antrean offline/retry berulang ribuan kali dari satu device tidak
 * menahan `offlineNodeProcessor` dengan query `<iq xmlns="encrypt">` berjam-jam.
 */
export function createGuardedMsgRetryCounterCache(
  nowFn: () => number = () => Date.now(),
  maxPerParticipantPerWindow: number = MAX_RETRIES_PER_PARTICIPANT_PER_WINDOW,
): CacheStore {
  const entries = new Map<string, CachedRetryValue>();
  const participantBursts = new Map<string, ParticipantBurstState>();

  const pruneEntries = (nowMs: number): void => {
    if (entries.size <= MAX_RETRY_CACHE_KEYS) return;
    for (const [k, v] of entries) {
      if (v.expiresAt <= nowMs || entries.size > MAX_RETRY_CACHE_KEYS) {
        entries.delete(k);
      }
      if (entries.size <= Math.floor(MAX_RETRY_CACHE_KEYS * 0.75)) break;
    }
  };

  const pruneParticipants = (nowMs: number): void => {
    if (participantBursts.size <= MAX_PARTICIPANT_BURST_ENTRIES) return;
    for (const [k, v] of participantBursts) {
      if (nowMs - v.windowStart >= RETRY_BURST_WINDOW_MS || participantBursts.size > MAX_PARTICIPANT_BURST_ENTRIES) {
        participantBursts.delete(k);
      }
      if (participantBursts.size <= Math.floor(MAX_PARTICIPANT_BURST_ENTRIES * 0.75)) break;
    }
  };

  const getRaw = (key: string): unknown => {
    const nowMs = nowFn();
    const existing = entries.get(key);
    if (existing) {
      if (existing.expiresAt > nowMs) {
        return existing.value;
      }
      entries.delete(key);
    }

    const participant = extractParticipantFromRetryKey(key);
    if (!participant) {
      return undefined;
    }

    const burst = participantBursts.get(participant);
    if (!burst || nowMs - burst.windowStart >= RETRY_BURST_WINDOW_MS) {
      pruneParticipants(nowMs);
      participantBursts.set(participant, { windowStart: nowMs, count: 1, warned: false });
      return undefined;
    }

    burst.count += 1;
    if (burst.count > maxPerParticipantPerWindow) {
      if (!burst.warned) {
        burst.warned = true;
        logger.warn(
          { participant, count: burst.count },
          "Meredam badai retry receipt berlebih per perangkat agar antrean offline/pesan segera pulih",
        );
      }
      return SUPPRESSED_RETRY_COUNT;
    }

    return undefined;
  };

  return {
    get: getRaw as CacheStore["get"],
    set(key: string, value: unknown): void {
      const nowMs = nowFn();
      pruneEntries(nowMs);
      entries.set(key, { value, expiresAt: nowMs + RETRY_KEY_TTL_MS });
    },
    del(key: string): void {
      entries.delete(key);
    },
    flushAll(): void {
      entries.clear();
      participantBursts.clear();
    },
    close(): void {
      entries.clear();
      participantBursts.clear();
    },
  };
}
