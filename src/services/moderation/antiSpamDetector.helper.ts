import type { WAMessage } from "@whiskeysockets/baileys";

import { env } from "../../config/env";
import { extractTextFromMessageContent } from "../../utils/messageText";

const MESSAGE_FLOOD_WINDOW_MS = 10_000;
const MESSAGE_FLOOD_LIMIT = 6;
const COMMAND_FLOOD_WINDOW_MS = 8_000;
const COMMAND_FLOOD_LIMIT = 4;
const REPEATED_TEXT_WINDOW_MS = 30_000;
const REPEATED_TEXT_LIMIT = 3;
const MEDIA_SPAM_WINDOW_MS = 15_000;
const MEDIA_SPAM_LIMIT = 4;
export const ANTISPAM_ACTION_COOLDOWN_MS = 20_000;

export interface SpamBucket {
  messageTimes: number[];
  commandTimes: number[];
  mediaTimes: number[];
  repeatedText?: { text: string; count: number; firstAt: number };
  lastActionAt?: number;
}

function pushWindow(values: number[], nextValue: number, windowMs: number): number[] {
  return [...values.filter((value) => nextValue - value <= windowMs), nextValue];
}

export class AntiSpamDetector {
  private static readonly MAX_BUCKET_ENTRIES = 1000;
  private static readonly BUCKET_TTL_MS = 10 * 60 * 1000;
  private readonly buckets = new Map<string, SpamBucket>();
  private lastBucketCleanupAt = 0;

  detect(groupJid: string, senderJid: string, message: WAMessage): string | null {
    const now = Date.now();
    const bucket = this.getBucket(groupJid, senderJid);
    const text = extractTextFromMessageContent(message.message).trim().toLowerCase();
    const isCommand = text.startsWith(env.COMMAND_PREFIX) || text.startsWith(".");

    const unwrapped =
      message.message?.ephemeralMessage?.message ??
      message.message?.viewOnceMessage?.message ??
      message.message?.viewOnceMessageV2?.message ??
      message.message?.documentWithCaptionMessage?.message ??
      message.message;

    const isMedia = Boolean(
      unwrapped?.imageMessage ??
      unwrapped?.videoMessage ??
      unwrapped?.audioMessage ??
      unwrapped?.documentMessage ??
      unwrapped?.stickerMessage,
    );

    bucket.messageTimes = pushWindow(bucket.messageTimes, now, MESSAGE_FLOOD_WINDOW_MS);
    if (bucket.messageTimes.length >= MESSAGE_FLOOD_LIMIT) return "pesan dikirim terlalu cepat";

    if (isCommand) {
      bucket.commandTimes = pushWindow(bucket.commandTimes, now, COMMAND_FLOOD_WINDOW_MS);
      if (bucket.commandTimes.length >= COMMAND_FLOOD_LIMIT) return "perintah dikirim bertubi-tubi";
    }

    if (text.length > 0) {
      if (bucket.repeatedText?.text === text && now - bucket.repeatedText.firstAt <= REPEATED_TEXT_WINDOW_MS) {
        bucket.repeatedText.count += 1;
      } else {
        bucket.repeatedText = { text, count: 1, firstAt: now };
      }
      if (bucket.repeatedText.count >= REPEATED_TEXT_LIMIT) return "teks yang sama dikirim berulang";
    }

    if (isMedia) {
      bucket.mediaTimes = pushWindow(bucket.mediaTimes, now, MEDIA_SPAM_WINDOW_MS);
      if (bucket.mediaTimes.length >= MEDIA_SPAM_LIMIT) return "spam media bertubi-tubi";
    }

    return null;
  }

  tryClaimActionCooldown(groupJid: string, senderJid: string, now = Date.now()): boolean {
    const bucket = this.getBucket(groupJid, senderJid);
    if (bucket.lastActionAt && now - bucket.lastActionAt < ANTISPAM_ACTION_COOLDOWN_MS) {
      return false;
    }
    bucket.lastActionAt = now;
    return true;
  }

  private getBucket(groupJid: string, senderJid: string): SpamBucket {
    this.pruneBucketsIfNeeded();
    const key = `${groupJid}:${senderJid}`;
    const existing = this.buckets.get(key);
    if (existing) return existing;

    if (this.buckets.size >= AntiSpamDetector.MAX_BUCKET_ENTRIES) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey) this.buckets.delete(oldestKey);
    }

    const nextBucket: SpamBucket = { messageTimes: [], commandTimes: [], mediaTimes: [] };
    this.buckets.set(key, nextBucket);
    return nextBucket;
  }

  private pruneBucketsIfNeeded(): void {
    const now = Date.now();
    if (now - this.lastBucketCleanupAt < 60_000) return;
    this.lastBucketCleanupAt = now;

    const expiryThreshold = now - AntiSpamDetector.BUCKET_TTL_MS;
    for (const [key, bucket] of this.buckets.entries()) {
      const lastActivity = Math.max(
        bucket.messageTimes[bucket.messageTimes.length - 1] ?? 0,
        bucket.commandTimes[bucket.commandTimes.length - 1] ?? 0,
        bucket.mediaTimes[bucket.mediaTimes.length - 1] ?? 0,
        bucket.lastActionAt ?? 0,
      );
      if (lastActivity < expiryThreshold) this.buckets.delete(key);
    }
  }
}
