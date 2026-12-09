import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

import { MAX_SAFE_IMAGE_PIXELS } from "../../../utils/imageSafety";
import { createTempDir, removeTempDir } from "../../../utils/tempFile";
import {
  runStickerFfmpeg,
  STICKER_SIZE,
  STICKER_TO_VIDEO_MAX_SECONDS,
} from "./animatedStickerFfmpeg.helper";

export function getAudioTempFileName(audioBuffer: Buffer): string {
  return audioBuffer.subarray(0, 4).toString("ascii") === "OggS" ? "audio.ogg" : "audio.bin";
}

/** Mengubah foto/gambar statis menjadi WebP 512x512 2-frame agar kompatibel dengan Sound Sticker WA. */
export async function encodeStaticImageToSoundStickerWebp(inputBuffer: Buffer): Promise<Buffer> {
  const pngBuffer = await sharp(inputBuffer, {
    animated: false,
    limitInputPixels: MAX_SAFE_IMAGE_PIXELS,
  })
    .rotate()
    .resize(STICKER_SIZE, STICKER_SIZE, {
      fit: "contain",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer();

  const tempDir = await createTempDir("sticker");
  const pngPath = path.join(tempDir, "frame.png");
  const webpPath = path.join(tempDir, "static-sound.webp");
  try {
    await writeFile(pngPath, pngBuffer);
    await runStickerFfmpeg([
      "-y",
      "-threads",
      "1",
      "-loop",
      "1",
      "-t",
      "2",
      "-i",
      pngPath,
      "-an",
      "-vf",
      `fps=1,scale=${String(STICKER_SIZE)}:${String(STICKER_SIZE)}:force_original_aspect_ratio=decrease,pad=${String(STICKER_SIZE)}:${String(STICKER_SIZE)}:(ow-iw)/2:(oh-ih)/2:color=0x00000000,format=rgba`,
      "-loop",
      "0",
      "-lossless",
      "0",
      "-q:v",
      "75",
      "-preset",
      "picture",
      webpPath,
    ]);
    return await readFile(webpPath);
  } finally {
    await removeTempDir(tempDir);
  }
}

/** Mengonversi stiker gambar statis + trek audio menjadi video MP4 bersuara (H.264 + AAC). */
export async function staticStickerToVideoBuffer(
  inputBuffer: Buffer,
  audioBuffer: Buffer,
): Promise<Buffer> {
  const pngBuffer = await sharp(inputBuffer, {
    animated: false,
    limitInputPixels: MAX_SAFE_IMAGE_PIXELS,
  })
    .rotate()
    .flatten({ background: { r: 18, g: 24, b: 32 } })
    .png()
    .toBuffer();

  const tempDir = await createTempDir("sticker");
  const pngPath = path.join(tempDir, "frame.png");
  const audioPath = path.join(tempDir, getAudioTempFileName(audioBuffer));
  const outputPath = path.join(tempDir, "sticker.mp4");

  try {
    await writeFile(pngPath, pngBuffer);
    await writeFile(audioPath, audioBuffer);
    await runStickerFfmpeg([
      "-y",
      "-threads",
      "1",
      "-loop",
      "1",
      "-framerate",
      "15",
      "-i",
      pngPath,
      "-t",
      String(STICKER_TO_VIDEO_MAX_SECONDS),
      "-i",
      audioPath,
      "-map",
      "0:v:0",
      "-map",
      "1:a:0",
      "-shortest",
      "-vf",
      "scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p",
      "-c:v",
      "libx264",
      "-tune",
      "stillimage",
      "-profile:v",
      "main",
      "-level",
      "4.1",
      "-preset",
      "veryfast",
      "-c:a",
      "aac",
      "-b:a",
      "96k",
      "-ac",
      "2",
      "-movflags",
      "+faststart",
      outputPath,
    ]);
    return await readFile(outputPath);
  } finally {
    await removeTempDir(tempDir);
  }
}
