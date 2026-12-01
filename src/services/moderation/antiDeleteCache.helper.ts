import { downloadMediaMessage, type WAMessage } from "@whiskeysockets/baileys";

import { extractMessageKeyAltJids, getMessageSenderJid, getPreferredUserJid, normalizeJid } from "../../utils/jid";
import { extractTextFromMessageContent } from "../../utils/messageText";

const MAX_CACHE_ENTRIES = 500;
const MAX_MEDIA_CACHE_BYTES = 2 * 1024 * 1024;
export const MAX_TOTAL_MEDIA_BYTES = 64 * 1024 * 1024;
const CACHE_TTL_MS = 2 * 60 * 60 * 1000;
const SUPPRESSION_TTL_MS = 10 * 60 * 1000;

export interface CachedMessage {
  id: string;
  groupJid: string;
  senderJid: string;
  senderAltJids?: string[];
  timestamp: number;
  text?: string;
  mediaType?: "image" | "sticker";
  mediaBuffer?: Buffer;
  caption?: string;
}

export class AntiDeleteMessageStore {
  private readonly messageCache = new Map<string, CachedMessage>();
  private readonly suppressedMessageKeys = new Map<string, number>();
  private currentMediaBytes = 0;

  getCurrentMediaBytes(): number {
    return this.currentMediaBytes;
  }

  suppressModerationDelete(chatJid: string, messageId: string): void {
    const key = `${normalizeJid(chatJid)}:${messageId}`;
    this.deleteFromCache(key);
    this.cleanExpiredSuppressedKeys();
    this.suppressedMessageKeys.set(key, Date.now());
  }

  isSuppressed(key: string): boolean {
    return this.suppressedMessageKeys.has(key);
  }

  consumeCached(key: string): CachedMessage | undefined {
    const cached = this.messageCache.get(key);
    if (!cached) return undefined;
    this.deleteFromCache(key);
    return cached;
  }

  deleteFromCache(key: string): boolean {
    const item = this.messageCache.get(key);
    if (!item) return false;
    if (item.mediaBuffer) {
      this.currentMediaBytes -= item.mediaBuffer.byteLength;
      if (this.currentMediaBytes < 0) this.currentMediaBytes = 0;
    }
    return this.messageCache.delete(key);
  }

  cacheMessage(msg: WAMessage): void {
    const remoteJid = msg.key.remoteJid;
    const id = msg.key.id;
    if (!remoteJid || !remoteJid.endsWith("@g.us") || !id || !msg.message) return;
    if (msg.key.fromMe || msg.message.protocolMessage) return;

    if (
      msg.message.viewOnceMessage ||
      msg.message.viewOnceMessageV2 ||
      (msg.message as { viewOnceMessageV2Extension?: unknown }).viewOnceMessageV2Extension
    ) {
      return;
    }

    const groupJid = normalizeJid(remoteJid);
    const key = `${groupJid}:${id}`;
    if (this.suppressedMessageKeys.has(key)) return;

    const unwrapped =
      msg.message.ephemeralMessage?.message ??
      msg.message.documentWithCaptionMessage?.message ??
      msg.message;

    if (
      unwrapped.viewOnceMessage ||
      unwrapped.viewOnceMessageV2 ||
      (unwrapped as { viewOnceMessageV2Extension?: unknown }).viewOnceMessageV2Extension
    ) {
      return;
    }

    const rawSenderJid = getMessageSenderJid(remoteJid, msg.key.participant);
    const senderAltJids = extractMessageKeyAltJids(msg.key);
    const senderJid = getPreferredUserJid(
      senderAltJids.includes(rawSenderJid) ? senderAltJids : [rawSenderJid, ...senderAltJids],
    );
    const text = extractTextFromMessageContent(msg.message);

    let mediaType: "image" | "sticker" | undefined;
    let caption: string | undefined;
    if (unwrapped.imageMessage) {
      mediaType = "image";
      caption = unwrapped.imageMessage.caption ?? undefined;
    } else if (unwrapped.stickerMessage) {
      mediaType = "sticker";
    }

    this.cleanExpiredCache();
    if (this.messageCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = this.messageCache.keys().next().value;
      if (oldestKey) this.deleteFromCache(oldestKey);
    }

    this.messageCache.set(key, {
      id,
      groupJid,
      senderJid,
      senderAltJids,
      timestamp: Date.now(),
      text: text.trim() ? text.trim() : undefined,
      mediaType,
      caption,
    });

    if (mediaType) {
      const fileLength = Number(
        unwrapped.imageMessage?.fileLength ?? unwrapped.stickerMessage?.fileLength ?? 0,
      );
      if (fileLength > 0 && fileLength <= MAX_MEDIA_CACHE_BYTES) {
        downloadMediaMessage(msg, "buffer", {})
          .then((buf) => {
            const mediaBuffer = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
            if (mediaBuffer.byteLength <= 0 || mediaBuffer.byteLength > MAX_MEDIA_CACHE_BYTES) return;
            const currentEntry = this.messageCache.get(key);
            if (currentEntry) {
              this.evictMediaUntilUnderCap(mediaBuffer.byteLength);
              currentEntry.mediaBuffer = mediaBuffer;
              this.currentMediaBytes += mediaBuffer.byteLength;
            }
          })
          .catch(() => undefined);
      }
    }
  }

  private evictMediaUntilUnderCap(additionalBytes: number): void {
    while (this.currentMediaBytes + additionalBytes > MAX_TOTAL_MEDIA_BYTES) {
      let evicted = false;
      for (const item of this.messageCache.values()) {
        if (item.mediaBuffer) {
          this.currentMediaBytes -= item.mediaBuffer.byteLength;
          delete item.mediaBuffer;
          evicted = true;
          break;
        }
      }
      if (!evicted) break;
    }
    if (this.currentMediaBytes < 0) this.currentMediaBytes = 0;
  }

  private cleanExpiredSuppressedKeys(): void {
    const now = Date.now();
    for (const [key, timestamp] of this.suppressedMessageKeys.entries()) {
      if (now - timestamp > SUPPRESSION_TTL_MS) this.suppressedMessageKeys.delete(key);
    }
  }

  private cleanExpiredCache(): void {
    const now = Date.now();
    for (const [key, item] of this.messageCache.entries()) {
      if (now - item.timestamp > CACHE_TTL_MS) this.deleteFromCache(key);
    }
  }
}
