import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import ffmpegStatic from "ffmpeg-static";

import { env } from "../../../config/env";
import { logger } from "../../../config/logger";
import { runExternalProcess } from "../../../utils/processRunner";
import { createTempDir, removeTempDir } from "../../../utils/tempFile";
import { clampText } from "../../../utils/xml";
import { videoNormalizeService } from "../videoNormalize.service";
import {
  MAX_AUTO_AUDIO_BYTES,
  MAX_AUTO_AUDIO_DURATION_SEC,
  MAX_DOWNLOADER_CAPTION_CHARS,
  type DownloadedMediaItem,
  type DownloaderMediaMeta,
  type ExtractedAudio,
} from "./downloader.types";

const MAX_METADATA_FILE_BYTES = 2 * 1024 * 1024;

function asNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = value.trim();
  return cleaned.length > 0 ? cleaned : undefined;
}

function asNestedRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function normalizeDescriptionText(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function formatDownloaderCaption(
  meta: DownloaderMediaMeta | null | undefined,
  maxChars = MAX_DOWNLOADER_CAPTION_CHARS,
): string | undefined {
  if (!meta) return undefined;

  const rawTitle = asNonEmptyString(meta.title)?.replace(/\s+/g, " ");
  const rawAuthor = asNonEmptyString(meta.author)?.replace(/\s+/g, " ");
  const rawDescription = meta.description ? normalizeDescriptionText(meta.description) : undefined;

  const description = rawDescription && rawDescription.length > 0 ? rawDescription : undefined;
  let title = rawTitle;

  if (title && /^Video by /i.test(title)) {
    title = undefined;
  }

  if (title && description) {
    const titlePrefix = title.slice(0, 30).toLowerCase();
    const descPrefix = description.replace(/\s+/g, " ").slice(0, 30).toLowerCase();
    if (titlePrefix.length >= 10 && titlePrefix === descPrefix) {
      title = undefined;
    } else if (title.toLowerCase() === description.toLowerCase()) {
      title = undefined;
    }
  }

  let author = rawAuthor;
  if (author && title?.toLowerCase() === author.toLowerCase()) {
    author = undefined;
  }

  const headerLines: string[] = [];
  if (title) {
    headerLines.push(`*${clampText(title, 160, "...")}*`);
    if (author) {
      headerLines.push(`_${clampText(author, 80, "...")}_`);
    }
  } else if (author) {
    headerLines.push(`*${clampText(author, 100, "...")}*`);
  }

  const parts: string[] = [];
  if (headerLines.length > 0) {
    parts.push(headerLines.join("\n"));
  }
  if (description) {
    parts.push(description);
  }

  if (parts.length === 0) return undefined;
  const combined = parts.join("\n\n").trim();
  if (!combined) return undefined;

  return clampText(combined, maxChars, "...");
}

async function findJsonFilesRecursive(dir: string): Promise<string[]> {
  const results: string[] = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return results;
  }

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await findJsonFilesRecursive(fullPath)));
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".json")) {
      results.push(fullPath);
    }
  }

  return results.sort((a, b) => {
    const aInfo = a.toLowerCase().endsWith(".info.json") ? 0 : 1;
    const bInfo = b.toLowerCase().endsWith(".info.json") ? 0 : 1;
    if (aInfo !== bInfo) return aInfo - bInfo;
    return a.localeCompare(b);
  });
}

function parseMetaFromJsonObject(raw: Record<string, unknown>): DownloaderMediaMeta | null {
  const authorObj = asNestedRecord(raw.author);
  const userObj = asNestedRecord(raw.user);
  const pinnerObj = asNestedRecord(raw.pinner);

  const title =
    asNonEmptyString(raw.title) ??
    asNonEmptyString(raw.grid_title) ??
    asNonEmptyString(raw.fulltitle);

  const author =
    asNonEmptyString(raw.uploader) ??
    asNonEmptyString(raw.channel) ??
    asNonEmptyString(raw.creator) ??
    asNonEmptyString(raw.fullname) ??
    asNonEmptyString(raw.username) ??
    asNonEmptyString(authorObj?.nick) ??
    asNonEmptyString(authorObj?.nickname) ??
    asNonEmptyString(authorObj?.name) ??
    asNonEmptyString(authorObj?.uniqueId) ??
    asNonEmptyString(userObj?.nick) ??
    asNonEmptyString(userObj?.name) ??
    asNonEmptyString(pinnerObj?.full_name) ??
    asNonEmptyString(pinnerObj?.username) ??
    asNonEmptyString(raw.uploader_id);

  const description =
    asNonEmptyString(raw.description) ??
    asNonEmptyString(raw.content) ??
    asNonEmptyString(raw.desc) ??
    asNonEmptyString(raw.caption) ??
    asNonEmptyString(raw.text);

  if (!title && !author && !description) return null;
  return { title, author, description };
}

export async function extractMetadataFromTempDir(
  tempDir: string,
): Promise<DownloaderMediaMeta | null> {
  const files = await findJsonFilesRecursive(tempDir);
  for (const filePath of files) {
    try {
      const info = await stat(filePath);
      if (info.size === 0 || info.size > MAX_METADATA_FILE_BYTES) continue;
      const rawText = await readFile(filePath, "utf-8");
      const parsed = asNestedRecord(JSON.parse(rawText));
      if (!parsed) continue;
      const meta = parseMetaFromJsonObject(parsed);
      if (meta) return meta;
    } catch (err: unknown) {
      logger.debug({ err, filePath }, "Gagal membaca file metadata JSON downloader");
    }
  }
  return null;
}

export async function extractAudioWithPolicyFromBuffer(
  videoBuffer: Buffer,
  knownDurationSec?: number | null,
): Promise<ExtractedAudio | undefined> {
  if (
    knownDurationSec !== undefined &&
    knownDurationSec !== null &&
    knownDurationSec > MAX_AUTO_AUDIO_DURATION_SEC
  ) {
    return undefined;
  }

  const tempDir = await createTempDir("dl-audio");
  const inputPath = path.join(tempDir, "input.mp4");
  const outputPath = path.join(tempDir, "audio.mp3");

  try {
    await writeFile(inputPath, videoBuffer);

    if (knownDurationSec === undefined || knownDurationSec === null) {
      const probedDuration = await videoNormalizeService.getVideoDurationSeconds(inputPath);
      if (probedDuration !== null && probedDuration > MAX_AUTO_AUDIO_DURATION_SEC) {
        return undefined;
      }
    }

    const ffmpegPath = env.FFMPEG_PATH ?? ffmpegStatic ?? "ffmpeg";
    await runExternalProcess(
      ffmpegPath,
      [
        "-y",
        "-threads",
        "1",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        inputPath,
        "-vn",
        "-c:a",
        "libmp3lame",
        "-b:a",
        "128k",
        outputPath,
      ],
      { timeoutMs: env.DOWNLOADER_TIMEOUT_MS },
    );

    const fileInfo = await stat(outputPath);
    if (fileInfo.size === 0 || fileInfo.size > MAX_AUTO_AUDIO_BYTES) {
      return undefined;
    }

    const buffer = await readFile(outputPath);
    if (buffer.byteLength === 0 || buffer.byteLength > MAX_AUTO_AUDIO_BYTES) {
      return undefined;
    }

    return { buffer, mimetype: "audio/mpeg" };
  } catch (err: unknown) {
    logger.debug({ err }, "Ekstraksi audio otomatis dilewati (tanpa trek audio atau gagal)");
    return undefined;
  } finally {
    await removeTempDir(tempDir);
  }
}

export async function tryExtractAutoAudioFromItems(
  items: readonly DownloadedMediaItem[],
): Promise<ExtractedAudio | undefined> {
  const firstVideo = items.find((item) => item.mediaType === "video");
  if (!firstVideo) return undefined;
  return extractAudioWithPolicyFromBuffer(firstVideo.buffer, firstVideo.durationSec);
}
