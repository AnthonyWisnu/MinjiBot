import sharp from "sharp";

import { AppUserError } from "../../errors/appUserError";
import { mediaQueueService } from "../../utils/boundedQueue";
import { MAX_SAFE_IMAGE_PIXELS } from "../../utils/imageSafety";
import { BoundedTtlCache } from "../../utils/ttlCache";
import { safeFetchExternal } from "../../utils/urlValidator";
import { clampText } from "../../utils/xml";
import {
  extractVideoFrameBuffer,
  fetchEmojiMixStickerBuffer,
  inspectMediaResolutionBuffer,
} from "./lightMaker/emojiMixAndProbe.helper";
import {
  type MediaResolutionInfo,
  type StyledFontVariant,
  emojiToKitchenCode,
  generateStyledFonts,
  parseEmojiMixPair,
} from "./lightMaker/styledFont.helper";
import { renderCarbonSvgBuffer, renderTahtaSvgBuffer } from "./lightMaker/tahtaAndCarbon.helper";
import { addStickerMetadata, DEFAULT_STICKER_AUTHOR } from "./sticker/stickerExif";

export {
  type MediaResolutionInfo,
  type StyledFontVariant,
  emojiToKitchenCode,
  generateStyledFonts,
  parseEmojiMixPair,
};

const MAX_RESIZE_DIM = 2048;
const MIN_RESIZE_DIM = 16;

export class LightMakerService {
  private readonly emojiMixUrlCache = new BoundedTtlCache<string>(250, 60 * 60 * 1000);

  constructor(private readonly fetchFn: typeof safeFetchExternal = safeFetchExternal) {}

  renderTahtaImage(rawText: string): Promise<Buffer> {
    return renderTahtaSvgBuffer(rawText);
  }

  renderCarbonImage(rawCode: string): Promise<Buffer> {
    return renderCarbonSvgBuffer(rawCode);
  }

  createEmojiMixSticker(emoji1: string, emoji2: string): Promise<Buffer> {
    return fetchEmojiMixStickerBuffer(this.fetchFn, this.emojiMixUrlCache, emoji1, emoji2);
  }

  async rewatermarkSticker(
    stickerBuffer: Buffer,
    rawPack: string,
    rawAuthor: string,
  ): Promise<Buffer> {
    const pack = clampText(rawPack.trim(), 40, "");
    const author = clampText(rawAuthor.trim() || DEFAULT_STICKER_AUTHOR, 40, "");
    if (!pack) {
      throw new AppUserError(
        "Format salah. Reply stiker lalu ketik: *.wm NamaPack | NamaAuthor*\nContoh: *.wm Stiker Gacor | Minji*",
      );
    }
    return addStickerMetadata(stickerBuffer, pack, author);
  }

  async resizeImageBuffer(inputBuffer: Buffer, width: number, height: number): Promise<Buffer> {
    if (
      !Number.isInteger(width) ||
      !Number.isInteger(height) ||
      width < MIN_RESIZE_DIM ||
      height < MIN_RESIZE_DIM ||
      width > MAX_RESIZE_DIM ||
      height > MAX_RESIZE_DIM
    ) {
      throw new AppUserError(
        `Ukuran lebar dan tinggi harus antara ${String(MIN_RESIZE_DIM)} sampai ${String(MAX_RESIZE_DIM)} piksel.`,
      );
    }
    return mediaQueueService.imageComputeQueue.run(async () =>
      sharp(inputBuffer, { animated: false, limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
        .rotate()
        .resize(width, height, { fit: "fill" })
        .png()
        .toBuffer(),
    );
  }

  inspectMediaResolution(
    inputBuffer: Buffer,
    mediaType: "image" | "sticker" | "video",
  ): Promise<MediaResolutionInfo> {
    return inspectMediaResolutionBuffer(inputBuffer, mediaType);
  }

  extractVideoFrame(videoBuffer: Buffer, seekSeconds: number): Promise<Buffer> {
    return extractVideoFrameBuffer(videoBuffer, seekSeconds);
  }
}

export const lightMakerService = new LightMakerService();
