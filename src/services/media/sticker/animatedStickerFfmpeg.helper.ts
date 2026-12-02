import ffmpegStatic from "ffmpeg-static";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

import { env } from "../../../config/env";
import { AppUserError } from "../../../errors/appUserError";
import { MAX_SAFE_ANIMATED_PAGES, MAX_SAFE_IMAGE_PIXELS } from "../../../utils/imageSafety";
import { runExternalProcess } from "../../../utils/processRunner";
import { createTempDir, removeTempDir } from "../../../utils/tempFile";

export const STICKER_SIZE = 512;
const ANIMATED_STICKER_SECONDS = 6;
export const SOUND_STICKER_MAX_SECONDS = 10;
const ANIMATED_STICKER_MAX_BYTES = 850 * 1024;
const SOUND_STICKER_AUDIO_MAX_BYTES = 500 * 1024;

export type VideoStickerWithSoundResult =
  | { webpBuffer: Buffer; hasAudio: false }
  | { webpBuffer: Buffer; hasAudio: true; audioBuffer: Buffer; durationSeconds: number };

export interface AnimatedStickerPreset {
  seconds: number;
  fps: number;
  quality: number;
}

const ANIMATED_STICKER_PRESETS: readonly AnimatedStickerPreset[] = [
  { seconds: 6, fps: 15, quality: 55 },
  { seconds: 6, fps: 12, quality: 38 },
  { seconds: 4, fps: 10, quality: 25 },
];

export const SOUND_STICKER_PRESETS: readonly AnimatedStickerPreset[] = [
  { seconds: SOUND_STICKER_MAX_SECONDS, fps: 12, quality: 45 },
  { seconds: SOUND_STICKER_MAX_SECONDS, fps: 10, quality: 30 },
  { seconds: SOUND_STICKER_MAX_SECONDS, fps: 8, quality: 22 },
  { seconds: ANIMATED_STICKER_SECONDS, fps: 10, quality: 22 },
];

export async function runStickerFfmpeg(args: string[]): Promise<void> {
  const ffmpegPath = env.FFMPEG_PATH ?? ffmpegStatic ?? "ffmpeg";
  try {
    await runExternalProcess(ffmpegPath, args, { timeoutMs: env.DOWNLOADER_TIMEOUT_MS });
  } catch (err: unknown) {
    if (err instanceof Error && err.message.includes("melewati batas waktu")) {
      throw new AppUserError("Konversi sticker melewati batas waktu.");
    }
    throw new Error(`Konversi sticker gagal: ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function encodeAnimatedStickerPreset(
  inputPath: string,
  outputPath: string,
  preset: AnimatedStickerPreset,
): Promise<void> {
  await runStickerFfmpeg([
    "-y",
    "-threads",
    "1",
    "-max_error_rate",
    "1.0",
    "-t",
    String(preset.seconds),
    "-i",
    inputPath,
    "-an",
    "-vf",
    `fps=${String(preset.fps)},scale=${String(STICKER_SIZE)}:${String(STICKER_SIZE)}:force_original_aspect_ratio=decrease,pad=${String(STICKER_SIZE)}:${String(STICKER_SIZE)}:(ow-iw)/2:(oh-ih)/2:color=0x00000000,format=rgba`,
    "-loop",
    "0",
    "-lossless",
    "0",
    "-q:v",
    String(preset.quality),
    "-preset",
    "default",
    outputPath,
  ]);
}

export async function encodeAnimatedStickerInTempDir(
  inputPath: string,
  outputPath: string,
  presets: readonly AnimatedStickerPreset[] = ANIMATED_STICKER_PRESETS,
): Promise<{ webpBuffer: Buffer; usedSeconds: number }> {
  let latestBuffer: Buffer | null = null;
  let latestSeconds = presets[0]?.seconds ?? ANIMATED_STICKER_SECONDS;

  for (const preset of presets) {
    await encodeAnimatedStickerPreset(inputPath, outputPath, preset);
    latestBuffer = await readFile(outputPath);
    latestSeconds = preset.seconds;
    if (latestBuffer.byteLength <= ANIMATED_STICKER_MAX_BYTES) {
      return { webpBuffer: latestBuffer, usedSeconds: latestSeconds };
    }
  }

  if (latestBuffer) return { webpBuffer: latestBuffer, usedSeconds: latestSeconds };
  throw new Error("Hasil konversi sticker video kosong.");
}

export async function extractOpusAudioTrack(
  inputPath: string,
  audioOutputPath: string,
  durationSeconds: number,
): Promise<Buffer | null> {
  const ffmpegPath = env.FFMPEG_PATH ?? ffmpegStatic ?? "ffmpeg";
  try {
    await runExternalProcess(
      ffmpegPath,
      [
        "-y", "-threads", "1", "-t", String(durationSeconds), "-i", inputPath,
        "-vn", "-map", "0:a:0", "-ac", "1", "-ar", "16000",
        "-c:a", "libopus", "-b:a", "24k", "-f", "ogg", audioOutputPath,
      ],
      { timeoutMs: env.DOWNLOADER_TIMEOUT_MS, throwOnNonZeroExit: false },
    );

    const audioBuffer = await readFile(audioOutputPath);
    if (
      audioBuffer.byteLength > 100 &&
      audioBuffer.byteLength <= SOUND_STICKER_AUDIO_MAX_BYTES &&
      audioBuffer.subarray(0, 4).toString("ascii") === "OggS"
    ) {
      return audioBuffer;
    }
  } catch {
    // Abaikan jika video tanpa trek audio
  }
  return null;
}

async function convertAnimatedInputToVideo(inputPath: string, outputPath: string): Promise<void> {
  await runStickerFfmpeg([
    "-y", "-threads", "1", "-t", String(SOUND_STICKER_MAX_SECONDS), "-i", inputPath, "-an",
    "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p",
    "-c:v", "libx264", "-profile:v", "main", "-level", "4.1", "-preset", "veryfast",
    "-movflags", "+faststart", outputPath,
  ]);
}

export async function animatedStickerToVideoBuffer(inputBuffer: Buffer): Promise<Buffer> {
  const metadata = await sharp(inputBuffer, { animated: true, limitInputPixels: MAX_SAFE_IMAGE_PIXELS }).metadata();
  if ((metadata.pages ?? 1) > MAX_SAFE_ANIMATED_PAGES) {
    throw new AppUserError("Durasi/jumlah frame stiker terlalu panjang (maks 150 frame).");
  }

  const tempDir = await createTempDir("sticker");
  const inputPath = path.join(tempDir, "sticker.webp");
  const gifPath = path.join(tempDir, "sticker.gif");
  const outputPath = path.join(tempDir, "sticker.mp4");

  try {
    await writeFile(inputPath, inputBuffer);
    try {
      await convertAnimatedInputToVideo(inputPath, outputPath);
    } catch {
      const gifBuffer = await sharp(inputBuffer, { animated: true, limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
        .gif({ effort: 4 })
        .toBuffer();
      await writeFile(gifPath, gifBuffer);
      await convertAnimatedInputToVideo(gifPath, outputPath);
    }
    return await readFile(outputPath);
  } finally {
    await removeTempDir(tempDir);
  }
}
