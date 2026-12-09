import { getAudioDuration } from "@whiskeysockets/baileys";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

import { AppUserError } from "../../errors/appUserError";
import { mediaQueueService } from "../../utils/boundedQueue";
import { MAX_SAFE_ANIMATED_PAGES, MAX_SAFE_IMAGE_PIXELS } from "../../utils/imageSafety";
import { createTempDir, removeTempDir } from "../../utils/tempFile";
import {
  SOUND_STICKER_MAX_SECONDS,
  SOUND_STICKER_PRESETS,
  STICKER_SIZE,
  type VideoStickerWithSoundResult,
  animatedStickerToVideoBuffer,
  encodeAnimatedStickerInTempDir,
  encodeStaticImageToSoundStickerWebp,
  extractOpusAudioTrack,
  staticStickerToVideoBuffer,
} from "./sticker/animatedStickerFfmpeg.helper";
import { computeBratLayout, createBratSvg, renderBratStickerWebp } from "./sticker/bratRenderer";
import { buildMemeOverlays, normalizeMemeText } from "./sticker/memeRenderer";
import {
  addStickerMetadata,
  DEFAULT_STICKER_AUTHOR,
  DEFAULT_STICKER_PACK,
} from "./sticker/stickerExif";

export {
  addStickerMetadata,
  computeBratLayout,
  createBratSvg,
  DEFAULT_STICKER_AUTHOR,
  DEFAULT_STICKER_PACK,
  type VideoStickerWithSoundResult,
};

export type StickerSourceType = "image" | "video" | "sticker";

export interface StickerImageResult {
  type: "image";
  buffer: Buffer;
  mimetype: "image/png";
  fileName: string;
}

export interface StickerVideoResult {
  type: "video";
  buffer: Buffer;
  mimetype: "video/mp4";
  fileName: string;
}

export type StickerToMediaResult = StickerImageResult | StickerVideoResult;

export class StickerService {
  async createSticker(inputBuffer: Buffer, sourceType: StickerSourceType): Promise<Buffer> {
    if (sourceType === "sticker") {
      const normalized = await mediaQueueService.imageComputeQueue.run(() =>
        this.normalizeExistingSticker(inputBuffer),
      );
      return addStickerMetadata(normalized);
    }

    const rawBuffer =
      sourceType === "image"
        ? await mediaQueueService.imageComputeQueue.run(() => this.createStaticSticker(inputBuffer))
        : await this.createAnimatedSticker(inputBuffer);

    return addStickerMetadata(rawBuffer);
  }

  /**
   * Membuat stiker animasi WebP berbranding dari video sekaligus mencoba mengekstrak
   * audio OGG/Opus mono; fallback ke `{ hasAudio: false }` bila video bisu.
   */
  async createVideoStickerWithSound(inputBuffer: Buffer): Promise<VideoStickerWithSoundResult> {
    return mediaQueueService.imageComputeQueue.run(async () => {
      const tempDir = await createTempDir("sticker");
      const inputPath = path.join(tempDir, `input-${randomUUID()}.video`);
      const outputPath = path.join(tempDir, "sticker.webp");
      const audioOutputPath = path.join(tempDir, "sticker-audio.ogg");

      try {
        await writeFile(inputPath, inputBuffer);
        const { webpBuffer, usedSeconds } = await encodeAnimatedStickerInTempDir(
          inputPath,
          outputPath,
          SOUND_STICKER_PRESETS,
        );
        const brandedWebp = await addStickerMetadata(webpBuffer);
        const extractedAudio = await extractOpusAudioTrack(
          inputPath,
          audioOutputPath,
          SOUND_STICKER_MAX_SECONDS,
        );

        if (!extractedAudio) return { webpBuffer: brandedWebp, hasAudio: false };
        return {
          webpBuffer: brandedWebp,
          hasAudio: true,
          audioBuffer: extractedAudio,
          durationSeconds: Math.max(usedSeconds, SOUND_STICKER_MAX_SECONDS),
        };
      } finally {
        await removeTempDir(tempDir);
      }
    });
  }

  async stickerToMedia(
    inputBuffer: Buffer,
    isAnimated: boolean,
    audioBuffer?: Buffer,
  ): Promise<StickerToMediaResult> {
    const detectedAnimated = await mediaQueueService.imageComputeQueue.run(() =>
      this.isAnimatedSticker(inputBuffer),
    );
    const hasMotion = isAnimated || detectedAnimated;

    if (audioBuffer) {
      const videoBuffer = hasMotion
        ? await animatedStickerToVideoBuffer(inputBuffer, audioBuffer)
        : await staticStickerToVideoBuffer(inputBuffer, audioBuffer);
      return {
        type: "video",
        buffer: videoBuffer,
        mimetype: "video/mp4",
        fileName: "minjibot-sticker.mp4",
      };
    }

    if (!hasMotion) {
      return {
        type: "image",
        buffer: await mediaQueueService.imageComputeQueue.run(() =>
          sharp(inputBuffer, { animated: false, limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
            .png()
            .toBuffer(),
        ),
        mimetype: "image/png",
        fileName: "minjibot-sticker.png",
      };
    }
    return {
      type: "video",
      buffer: await animatedStickerToVideoBuffer(inputBuffer),
      mimetype: "video/mp4",
      fileName: "minjibot-sticker.mp4",
    };
  }

  /** Mengekstrak trek audio OGG/Opus mono maksimal 15 detik dari audio/video apa pun. */
  async extractSoundClip(
    mediaBuffer: Buffer,
  ): Promise<{ audioBuffer: Buffer; durationSeconds: number }> {
    return mediaQueueService.imageComputeQueue.run(async () => {
      const tempDir = await createTempDir("sticker");
      const inputPath = path.join(tempDir, `sound-in-${randomUUID()}.bin`);
      const audioOutputPath = path.join(tempDir, "clip.ogg");
      try {
        await writeFile(inputPath, mediaBuffer);
        const audioBuffer = await extractOpusAudioTrack(
          inputPath,
          audioOutputPath,
          SOUND_STICKER_MAX_SECONDS,
        );
        if (!audioBuffer) {
          throw new AppUserError("Media tersebut tidak memiliki trek audio yang dapat dipakai.");
        }
        const rawDuration = await getAudioDuration(audioBuffer).catch(() => undefined);
        const durationSeconds = Math.max(
          1,
          Math.min(SOUND_STICKER_MAX_SECONDS, Math.round(rawDuration ?? SOUND_STICKER_MAX_SECONDS)),
        );
        return { audioBuffer, durationSeconds };
      } finally {
        await removeTempDir(tempDir);
      }
    });
  }

  /** Menggabungkan visual (video/foto/stiker) dan sumber audio terpisah menjadi Sound Sticker. */
  async createCustomSoundSticker(params: {
    visualBuffer: Buffer;
    visualType: StickerSourceType;
    audioSourceBuffer?: Buffer;
    preEncodedAudio?: { audioBuffer: Buffer; durationSeconds: number };
  }): Promise<{ webpBuffer: Buffer; audioBuffer: Buffer; durationSeconds: number }> {
    const { visualBuffer, visualType, audioSourceBuffer, preEncodedAudio } = params;
    const clip =
      preEncodedAudio ??
      (audioSourceBuffer ? await this.extractSoundClip(audioSourceBuffer) : null);
    if (!clip) {
      throw new AppUserError("Sumber audio tidak ditemukan untuk digabungkan ke stiker.");
    }

    const webpBuffer = await mediaQueueService.imageComputeQueue.run(async () => {
      if (visualType === "video") {
        const encoded = await this.encodeVideoBufferToWebp(visualBuffer, SOUND_STICKER_PRESETS);
        return await addStickerMetadata(encoded.webpBuffer);
      }

      if (visualType === "sticker") {
        const animated = await this.isAnimatedSticker(visualBuffer);
        const baseWebp = animated
          ? await this.normalizeExistingSticker(visualBuffer)
          : await encodeStaticImageToSoundStickerWebp(visualBuffer);
        return addStickerMetadata(baseWebp);
      }

      return addStickerMetadata(await encodeStaticImageToSoundStickerWebp(visualBuffer));
    });

    return {
      webpBuffer,
      audioBuffer: clip.audioBuffer,
      durationSeconds: clip.durationSeconds,
    };
  }

  async createMemeSticker(
    inputBuffer: Buffer,
    topText: string,
    bottomText: string,
  ): Promise<Buffer> {
    const normalizedTopText = normalizeMemeText(topText);
    const normalizedBottomText = normalizeMemeText(bottomText);
    if (!normalizedTopText && !normalizedBottomText) {
      throw new AppUserError("Teks meme tidak boleh kosong.");
    }

    const memeWebp = await mediaQueueService.imageComputeQueue.run(async () => {
      const { data: fittedImage, info } = await sharp(inputBuffer, {
        animated: false,
        limitInputPixels: MAX_SAFE_IMAGE_PIXELS,
      })
        .rotate()
        .resize(STICKER_SIZE, STICKER_SIZE, { fit: "inside" })
        .png()
        .toBuffer({ resolveWithObject: true });

      const overlays = await buildMemeOverlays(
        normalizedTopText,
        normalizedBottomText,
        info.width,
        info.height,
      );
      const compositedImage = await sharp(fittedImage, { limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
        .composite(overlays)
        .png()
        .toBuffer();

      return sharp(compositedImage, { limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
        .resize(STICKER_SIZE, STICKER_SIZE, {
          fit: "contain",
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        })
        .webp({ quality: 85, effort: 4 })
        .toBuffer();
    });

    return addStickerMetadata(memeWebp);
  }

  async createBratSticker(text: string): Promise<Buffer> {
    const trimmed = text.trim();
    if (!trimmed) throw new AppUserError("Teks stiker brat tidak boleh kosong.");
    return addStickerMetadata(
      await mediaQueueService.imageComputeQueue.run(() => renderBratStickerWebp(trimmed)),
    );
  }

  private async normalizeExistingSticker(inputBuffer: Buffer): Promise<Buffer> {
    const metadata = await sharp(inputBuffer, {
      animated: true,
      limitInputPixels: MAX_SAFE_IMAGE_PIXELS,
    }).metadata();
    const pages = metadata.pages ?? 1;
    if (pages > MAX_SAFE_ANIMATED_PAGES) {
      throw new AppUserError("Durasi/jumlah frame stiker terlalu panjang (maks 150 frame).");
    }
    const isAnimated =
      pages > 1 ||
      (metadata.delay?.length ?? 0) > 1 ||
      (metadata.pageHeight !== undefined && metadata.pageHeight < metadata.height);

    if (isAnimated && metadata.format === "webp") return inputBuffer;
    if (
      !isAnimated &&
      metadata.format === "webp" &&
      metadata.width === STICKER_SIZE &&
      metadata.height === STICKER_SIZE
    ) {
      return inputBuffer;
    }
    return this.createStaticSticker(inputBuffer);
  }

  private async isAnimatedSticker(inputBuffer: Buffer): Promise<boolean> {
    const metadata = await sharp(inputBuffer, {
      animated: true,
      limitInputPixels: MAX_SAFE_IMAGE_PIXELS,
    }).metadata();
    const pages = metadata.pages ?? 1;
    if (pages > MAX_SAFE_ANIMATED_PAGES) {
      throw new AppUserError("Durasi/jumlah frame stiker terlalu panjang (maks 150 frame).");
    }
    return (
      pages > 1 ||
      (metadata.delay?.length ?? 0) > 1 ||
      (metadata.pageHeight !== undefined && metadata.pageHeight < metadata.height)
    );
  }

  private async createStaticSticker(inputBuffer: Buffer): Promise<Buffer> {
    return sharp(inputBuffer, { animated: false, limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
      .rotate()
      .resize(STICKER_SIZE, STICKER_SIZE, {
        fit: "contain",
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
      .webp({ quality: 85, effort: 4 })
      .toBuffer();
  }

  private async encodeVideoBufferToWebp(
    inputBuffer: Buffer,
    presets?: Parameters<typeof encodeAnimatedStickerInTempDir>[2],
  ): Promise<{ webpBuffer: Buffer; usedSeconds: number }> {
    const tempDir = await createTempDir("sticker");
    const inputPath = path.join(tempDir, `input-${randomUUID()}.video`);
    const outputPath = path.join(tempDir, "sticker.webp");
    try {
      await writeFile(inputPath, inputBuffer);
      return await encodeAnimatedStickerInTempDir(inputPath, outputPath, presets);
    } finally {
      await removeTempDir(tempDir);
    }
  }

  private async createAnimatedSticker(inputBuffer: Buffer): Promise<Buffer> {
    return mediaQueueService.imageComputeQueue.run(async () => {
      const encoded = await this.encodeVideoBufferToWebp(inputBuffer);
      return encoded.webpBuffer;
    });
  }
}

export const stickerService = new StickerService();
