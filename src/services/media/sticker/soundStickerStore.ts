import type { proto } from "@whiskeysockets/baileys";

export interface CachedAudioStickerEntry {
  stickerMessage?: proto.Message.IStickerMessage;
  audioMessage: proto.Message.IAudioMessage;
  cachedAt: number;
}

export interface PendingUserSoundClip {
  audioBuffer: Buffer;
  durationSeconds: number;
  createdAt: number;
}

const INCOMING_STICKER_TTL_MS = 6 * 60 * 60 * 1000;
const INCOMING_STICKER_MAX_ENTRIES = 500;

const PENDING_CLIP_TTL_MS = 5 * 60 * 1000;
const PENDING_CLIP_MAX_ENTRIES = 100;

const incomingStickers = new Map<string, CachedAudioStickerEntry>();
const pendingUserClips = new Map<string, PendingUserSoundClip>();

function pruneMapByTtlAndLimit<T>(
  store: Map<string, T>,
  maxEntries: number,
  isExpired: (value: T, nowMs: number) => boolean,
  nowMs: number,
): void {
  for (const [k, v] of store.entries()) {
    if (isExpired(v, nowMs)) {
      store.delete(k);
    }
  }
  while (store.size > maxEntries) {
    const oldestKey = store.keys().next().value;
    if (!oldestKey) break;
    store.delete(oldestKey);
  }
}

function buildMessageCacheKey(chatJid: string, messageId: string): string {
  return `${chatJid}:${messageId}`;
}

function buildUserClipKey(chatJid: string, senderJid: string): string {
  return `${chatJid}:${senderJid}`;
}

/**
 * Menyimpan metadata proto Sound Sticker (sticker + audio tag 134/26) sementara di memori
 * agar .toimg/.tovideo tetap menemukan trek audio meski reply WA memotong tag tambahan.
 */
export function rememberIncomingAudioSticker(
  chatJid: string | null | undefined,
  messageId: string | null | undefined,
  entry: Omit<CachedAudioStickerEntry, "cachedAt">,
  nowMs: number = Date.now(),
): void {
  if (!chatJid || !messageId) return;
  const key = buildMessageCacheKey(chatJid, messageId);
  incomingStickers.delete(key);
  incomingStickers.set(key, { ...entry, cachedAt: nowMs });
  pruneMapByTtlAndLimit(
    incomingStickers,
    INCOMING_STICKER_MAX_ENTRIES,
    (v, ts) => ts - v.cachedAt > INCOMING_STICKER_TTL_MS,
    nowMs,
  );
}

/**
 * Mengambil metadata Sound Sticker dari cache memori jika belum kedaluwarsa.
 */
export function getCachedAudioSticker(
  chatJid: string | null | undefined,
  messageId: string | null | undefined,
  nowMs: number = Date.now(),
): CachedAudioStickerEntry | null {
  if (!chatJid || !messageId) return null;
  const key = buildMessageCacheKey(chatJid, messageId);
  const entry = incomingStickers.get(key);
  if (!entry) return null;
  if (nowMs - entry.cachedAt > INCOMING_STICKER_TTL_MS) {
    incomingStickers.delete(key);
    return null;
  }
  return entry;
}

/**
 * Menyimpan klip audio Opus sementara per pengguna dalam obrolan untuk mode 2-langkah `.sa sound`.
 */
export function setPendingUserSoundClip(
  chatJid: string,
  senderJid: string,
  clip: Omit<PendingUserSoundClip, "createdAt">,
  nowMs: number = Date.now(),
): void {
  const key = buildUserClipKey(chatJid, senderJid);
  pendingUserClips.delete(key);
  pendingUserClips.set(key, { ...clip, createdAt: nowMs });
  pruneMapByTtlAndLimit(
    pendingUserClips,
    PENDING_CLIP_MAX_ENTRIES,
    (v, ts) => ts - v.createdAt > PENDING_CLIP_TTL_MS,
    nowMs,
  );
}

/**
 * Membaca klip audio sementara pengguna bila masih aktif dalam jendela 5 menit.
 */
export function peekPendingUserSoundClip(
  chatJid: string,
  senderJid: string,
  nowMs: number = Date.now(),
): PendingUserSoundClip | null {
  const key = buildUserClipKey(chatJid, senderJid);
  const clip = pendingUserClips.get(key);
  if (!clip) return null;
  if (nowMs - clip.createdAt > PENDING_CLIP_TTL_MS) {
    pendingUserClips.delete(key);
    return null;
  }
  return clip;
}

/**
 * Menghapus klip audio sementara pengguna setelah berhasil digabung ke stiker.
 */
export function clearPendingUserSoundClip(chatJid: string, senderJid: string): void {
  pendingUserClips.delete(buildUserClipKey(chatJid, senderJid));
}

export function clearSoundStickerStoresForTests(): void {
  incomingStickers.clear();
  pendingUserClips.clear();
}
