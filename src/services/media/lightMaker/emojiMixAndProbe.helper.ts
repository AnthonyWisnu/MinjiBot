import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import ffmpegStatic from "ffmpeg-static";
import sharp from "sharp";

import { env } from "../../../config/env";
import { AppUserError } from "../../../errors/appUserError";
import { mediaQueueService } from "../../../utils/boundedQueue";
import { MAX_SAFE_IMAGE_PIXELS } from "../../../utils/imageSafety";
import { runExternalProcess } from "../../../utils/processRunner";
import { createTempDir, removeTempDir } from "../../../utils/tempFile";
import type { BoundedTtlCache } from "../../../utils/ttlCache";
import type { safeFetchExternal } from "../../../utils/urlValidator";
import { addStickerMetadata, DEFAULT_STICKER_AUTHOR } from "../sticker/stickerExif";
import { emojiToKitchenCode, type MediaResolutionInfo } from "./styledFont.helper";

const STICKER_SIZE = 512;

const EMOJI_KITCHEN_DATES = [
  "20240206", "20231113", "20230803", "20230418", "20230301", "20221101", "20220823",
  "20220506", "20220203", "20211115", "20210831", "20210521", "20210218", "20201001",
] as const;

export async function fetchEmojiMixStickerBuffer(
  fetchFn: typeof safeFetchExternal,
  emojiMixUrlCache: BoundedTtlCache<string>,
  emoji1: string,
  emoji2: string,
): Promise<Buffer> {
  const c1 = emojiToKitchenCode(emoji1, false);
  const c2 = emojiToKitchenCode(emoji2, false);
  const c1v = emojiToKitchenCode(emoji1, true);
  const c2v = emojiToKitchenCode(emoji2, true);
  if (!c1 || !c2) throw new AppUserError("Masukkan 2 emoji yang valid. Contoh: *.emojimix 😂+🔥*");

  const cacheKey = `${c1}|${c2}`;
  let matchedUrl = emojiMixUrlCache.get(cacheKey);
  if (!matchedUrl) {
    const codePairs: [string, string][] = [[c1, c2], [c2, c1]];
    if (c1v !== c1 || c2v !== c2) codePairs.push([c1v, c2v], [c2v, c1v], [c1v, c2], [c1, c2v]);

    const candidateUrls: string[] = [];
    const seen = new Set<string>();
    for (const date of EMOJI_KITCHEN_DATES) {
      for (const [a, b] of codePairs) {
        const url = `https://www.gstatic.com/android/keyboard/emojikitchen/${date}/${a}/${a}_${b}.png`;
        if (!seen.has(url)) {
          seen.add(url);
          candidateUrls.push(url);
        }
      }
    }

    for (let i = 0; i < candidateUrls.length && !matchedUrl; i += 8) {
      const checks = await Promise.allSettled(
        candidateUrls.slice(i, i + 8).map(async (url) => {
          const resp = await fetchFn(url, { method: "HEAD", allowedDomains: ["gstatic.com"], signal: AbortSignal.timeout(4_500) });
          await resp.body?.cancel();
          return resp.ok ? url : null;
        }),
      );
      for (const res of checks) {
        if (res.status === "fulfilled" && res.value) {
          matchedUrl = res.value;
          break;
        }
      }
    }

    if (!matchedUrl) {
      throw new AppUserError("Kombinasi emoji tersebut belum tersedia di Emoji Kitchen. Coba kombinasi lain seperti *.emojimix 😂+🔥* atau *.emojimix 😍+👻*!");
    }
    emojiMixUrlCache.set(cacheKey, matchedUrl);
  }

  const resp = await fetchFn(matchedUrl, { method: "GET", allowedDomains: ["gstatic.com"], signal: AbortSignal.timeout(10_000) });
  if (!resp.ok) throw new AppUserError("Gagal mengunduh gambar EmojiMix. Silakan coba lagi.");

  const pngBuffer = Buffer.from(await resp.arrayBuffer());
  const webpBuffer = await mediaQueueService.imageComputeQueue.run(async () =>
    sharp(pngBuffer, { limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
      .resize(STICKER_SIZE, STICKER_SIZE, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .webp({ quality: 90, effort: 4 })
      .toBuffer(),
  );
  return addStickerMetadata(webpBuffer, "MinjiBot EmojiMix", DEFAULT_STICKER_AUTHOR);
}

export async function inspectMediaResolutionBuffer(
  inputBuffer: Buffer,
  mediaType: "image" | "sticker" | "video",
): Promise<MediaResolutionInfo> {
  if (mediaType === "image" || mediaType === "sticker") {
    const meta = await sharp(inputBuffer, { animated: true, limitInputPixels: MAX_SAFE_IMAGE_PIXELS }).metadata();
    return {
      mediaType,
      width: meta.width,
      height: meta.pageHeight ?? meta.height,
      format: meta.format.toUpperCase(),
      sizeBytes: inputBuffer.byteLength,
      durationSec: null,
      isAnimated: (meta.pages ?? 1) > 1,
    };
  }

  const tempDir = await createTempDir("cekreso");
  const videoPath = path.join(tempDir, `probe-${randomUUID()}.mp4`);
  try {
    await writeFile(videoPath, inputBuffer);
    const ffmpegPath = env.FFMPEG_PATH ?? ffmpegStatic ?? "ffmpeg";
    const result = await runExternalProcess(ffmpegPath, ["-hide_banner", "-i", videoPath], {
      timeoutMs: 8_000,
      throwOnNonZeroExit: false,
    });
    const dimMatch = /Video:.*?,\s*(\d{2,5})x(\d{2,5})/i.exec(result.stderr);
    const durMatch = /Duration:\s*(\d{2,}):(\d{2}):(\d{2}(?:\.\d+)?)/i.exec(result.stderr);
    const width = dimMatch?.[1] ? Number.parseInt(dimMatch[1], 10) : null;
    const height = dimMatch?.[2] ? Number.parseInt(dimMatch[2], 10) : null;
    const durationSec =
      durMatch?.[1] && durMatch[2] && durMatch[3]
        ? Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3])
        : null;
    return { mediaType: "video", width, height, format: "MP4 / VIDEO", sizeBytes: inputBuffer.byteLength, durationSec, isAnimated: true };
  } finally {
    await removeTempDir(tempDir);
  }
}

export async function extractVideoFrameBuffer(videoBuffer: Buffer, seekSeconds: number): Promise<Buffer> {
  if (!Number.isFinite(seekSeconds) || seekSeconds < 0 || seekSeconds > 3600) {
    throw new AppUserError("Detik pengambilan frame harus antara 0 sampai 3600 detik.");
  }
  return mediaQueueService.imageComputeQueue.run(async () => {
    const tempDir = await createTempDir("getfoto");
    const inputPath = path.join(tempDir, `vid-${randomUUID()}.mp4`);
    const outputPath = path.join(tempDir, "frame.jpg");
    try {
      await writeFile(inputPath, videoBuffer);
      const ffmpegPath = env.FFMPEG_PATH ?? ffmpegStatic ?? "ffmpeg";
      await runExternalProcess(
        ffmpegPath,
        ["-y", "-threads", "1", "-ss", String(seekSeconds), "-i", inputPath, "-frames:v", "1", "-q:v", "2", outputPath],
        { timeoutMs: 15_000 },
      );
      return await readFile(outputPath);
    } catch {
      throw new AppUserError(`Gagal mengambil foto dari detik ke-${String(seekSeconds)}. Pastikan detik tidak melebihi durasi video.`);
    } finally {
      await removeTempDir(tempDir);
    }
  });
}
