import {
  Browsers,
  DEFAULT_CONNECTION_CONFIG,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  makeWASocket,
  useMultiFileAuthState,
  type GroupMetadata,
  type WASocket,
  type WAVersion,
} from "@whiskeysockets/baileys";
import { mkdir } from "node:fs/promises";
import path from "node:path";

import { env } from "../config/env";
import { logger } from "../config/logger";
import { normalizeJid } from "../utils/jid";
import { LruCache } from "../utils/lruCache";
import {
  createGuardedSignalRepository,
  pruneOversizedSessionFiles,
  wrapAuthKeysWithSessionPruner,
} from "./authStateGuard";
import { GroupMetadataCacheManager } from "./groupMetadataCache";
import { messageRetryStore } from "./messageRetryStore";
import {
  installAudioStickerCodecHooks,
  patchAudioStickerBeforeSending,
} from "./proto/audioStickerCodec";
import { createGuardedMsgRetryCounterCache } from "./retryStormGuard";

export interface BotSocket {
  socket: WASocket;
  saveCreds: () => Promise<void>;
}

/**
 * LRU cache untuk GroupMetadata (500 grup, TTL 5 menit).
 * Mencegah query metadata berulang ke server WhatsApp.
 */
export const groupMetadataCache = new LruCache<string, GroupMetadata>(500, 5 * 60 * 1000);
export const groupMetadataCacheManager = new GroupMetadataCacheManager(groupMetadataCache);

export async function createBotSocket(): Promise<BotSocket> {
  const sessionDir = path.resolve(env.SESSION_DIR);
  await mkdir(sessionDir, { recursive: true });
  await pruneOversizedSessionFiles(sessionDir);

  const { state, saveCreds } = await useMultiFileAuthState(sessionDir);
  const baileysLogger = logger.child({ module: "baileys" });
  const guardedAuth = {
    creds: state.creds,
    keys: makeCacheableSignalKeyStore(wrapAuthKeysWithSessionPruner(state.keys), baileysLogger),
  };

  let version: WAVersion = DEFAULT_CONNECTION_CONFIG.version;
  let isLatest = false;

  try {
    const versionResult = await Promise.race([
      fetchLatestBaileysVersion(),
      new Promise<never>((_, reject) =>
        setTimeout(() => {
          reject(new Error("Timeout fetching latest Baileys version (5000ms)"));
        }, 5000),
      ),
    ]);
    version = versionResult.version;
    isLatest = versionResult.isLatest;
  } catch (error: unknown) {
    logger.warn(
      { err: error, fallbackVersion: version.join(".") },
      "Gagal mengambil versi Baileys terbaru, menggunakan fallback default",
    );
  }

  logger.info(
    {
      version: version.join("."),
      isLatest,
      sessionDir,
    },
    "Menyiapkan koneksi Baileys",
  );

  installAudioStickerCodecHooks();

  let fetchGroupMetadataCached: ((jid: string) => Promise<GroupMetadata>) | null = null;

  const socket = makeWASocket({
    auth: guardedAuth,
    version,
    browser: Browsers.ubuntu(env.BOT_BROWSER_NAME),
    logger: baileysLogger,
    makeSignalRepository: createGuardedSignalRepository(),
    markOnlineOnConnect: false,
    syncFullHistory: false,
    keepAliveIntervalMs: 25_000,
    connectTimeoutMs: 60_000,
    defaultQueryTimeoutMs: 60_000,
    retryRequestDelayMs: 100,
    msgRetryCounterCache: createGuardedMsgRetryCounterCache(),
    cachedGroupMetadata: async (jid) => {
      if (fetchGroupMetadataCached) {
        return fetchGroupMetadataCached(jid).catch(() => undefined);
      }
      return groupMetadataCache.get(normalizeJid(jid));
    },
    getMessage: (key) => {
      if (!key.id) return Promise.resolve(undefined);
      return Promise.resolve(messageRetryStore.get(key.id));
    },
    patchMessageBeforeSending: (msg) => patchAudioStickerBeforeSending(msg),
  });

  fetchGroupMetadataCached = groupMetadataCacheManager.installOnSocket(socket);

  return {
    socket,
    saveCreds,
  };
}
