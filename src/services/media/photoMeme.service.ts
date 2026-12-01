import sharp from "sharp";

import { AppUserError } from "../../errors/appUserError";
import { mediaQueueService } from "../../utils/boundedQueue";
import { MAX_SAFE_IMAGE_PIXELS } from "../../utils/imageSafety";
import {
  makeCircularPng,
  type MemeTemplateKind,
  renderMemeTemplateImage,
} from "./meme/memeTemplates.helper";
import {
  renderMarriageBookCard,
  renderPolaroidCard,
  renderShipCompatCard,
} from "./meme/socialCards.helper";
import { addStickerMetadata, DEFAULT_STICKER_AUTHOR } from "./sticker/stickerExif";

export type { MemeTemplateKind };
export type ImageFilterKind =
  | "blur"
  | "grayscale"
  | "invert"
  | "sepia"
  | "pixelate"
  | "mirror";

export class PhotoMemeService {
  renderMemeOverlay(
    inputBuffer: Buffer,
    template: MemeTemplateKind,
    labelText?: string,
  ): Promise<Buffer> {
    return renderMemeTemplateImage(inputBuffer, template, labelText);
  }

  async applyFilter(inputBuffer: Buffer, filter: ImageFilterKind): Promise<Buffer> {
    return mediaQueueService.imageComputeQueue.run(async () => {
      const pipeline = sharp(inputBuffer, {
        animated: false,
        limitInputPixels: MAX_SAFE_IMAGE_PIXELS,
      })
        .rotate()
        .resize(800, 800, { fit: "inside", withoutEnlargement: true });

      if (filter === "blur") {
        return pipeline.blur(8).png().toBuffer();
      }
      if (filter === "grayscale") {
        return pipeline.grayscale().png().toBuffer();
      }
      if (filter === "invert") {
        return pipeline.negate({ alpha: false }).png().toBuffer();
      }
      if (filter === "sepia") {
        return pipeline
          .modulate({ saturation: 0.45 })
          .tint({ r: 226, g: 186, b: 132 })
          .png()
          .toBuffer();
      }
      if (filter === "mirror") {
        return pipeline.flop().png().toBuffer();
      }

      const { data: basePng, info } = await pipeline.png().toBuffer({ resolveWithObject: true });
      const smallW = Math.max(16, Math.round(info.width / 16));
      const smallH = Math.max(16, Math.round(info.height / 16));
      const tiny = await sharp(basePng, { limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
        .resize(smallW, smallH, { kernel: sharp.kernel.nearest })
        .png()
        .toBuffer();
      return sharp(tiny, { limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
        .resize(info.width, info.height, { kernel: sharp.kernel.nearest })
        .png()
        .toBuffer();
    });
  }

  async rotateImage(inputBuffer: Buffer, angle: number): Promise<Buffer> {
    if (![90, 180, 270].includes(angle)) {
      throw new AppUserError("Sudut putar harus 90, 180, atau 270 derajat. Contoh: *.rotate 90*");
    }
    return mediaQueueService.imageComputeQueue.run(async () =>
      sharp(inputBuffer, { animated: false, limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
        .rotate(angle)
        .resize(800, 800, { fit: "inside", withoutEnlargement: true })
        .png()
        .toBuffer(),
    );
  }

  async createCircleSticker(inputBuffer: Buffer): Promise<Buffer> {
    const webpBuf = await mediaQueueService.imageComputeQueue.run(async () => {
      const circlePng = await makeCircularPng(inputBuffer, 512);
      return sharp(circlePng, { limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
        .webp({ quality: 90, effort: 4 })
        .toBuffer();
    });
    return addStickerMetadata(webpBuf, "MinjiBot Circle Pack", DEFAULT_STICKER_AUTHOR);
  }

  renderPolaroid(inputBuffer: Buffer, rawCaption: string): Promise<Buffer> {
    return renderPolaroidCard(inputBuffer, rawCaption);
  }

  renderShipCard(input: {
    avatarA: Buffer;
    avatarB: Buffer;
    nameA: string;
    nameB: string;
    percentage: number;
    verdict: string;
  }): Promise<Buffer> {
    return renderShipCompatCard(input);
  }

  renderMarriageCard(input: {
    avatarA: Buffer;
    avatarB: Buffer;
    nameA: string;
    nameB: string;
    dowryLabel: string;
    dateLabel: string;
  }): Promise<Buffer> {
    return renderMarriageBookCard(input);
  }
}

export const photoMemeService = new PhotoMemeService();
