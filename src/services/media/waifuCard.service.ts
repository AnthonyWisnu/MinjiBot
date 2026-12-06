import sharp, { type OverlayOptions } from "sharp";

import { mediaQueueService } from "../../utils/boundedQueue";
import { fetchBufferWithLimit } from "../../utils/httpStream";
import { MAX_SAFE_IMAGE_PIXELS } from "../../utils/imageSafety";
import { LruCache } from "../../utils/lruCache";
import { renderNpcFallbackAvatarImage } from "../fun/npc/npcAvatarRenderer.helper";
import { findCuratedGameCharacter } from "../fun/npcCharacterCatalog";
import { MAX_NPC_PARTNER_SLOTS, type NpcPartnerEntry } from "../rpg/rpgState";
import { avatarService } from "./avatar.service";
import { createCircularAvatar } from "./banner/eventBanner.catalog";
import {
  buildWaifuCardBaseSvg,
  buildWaifuPortraitOverlaySvg,
  getWaifuSlotCoords,
  WAIFU_OWNER_AVATAR_LEFT,
  WAIFU_OWNER_AVATAR_SIZE,
  WAIFU_OWNER_AVATAR_TOP,
  WAIFU_PORTRAIT_H,
  WAIFU_PORTRAIT_W,
  type WaifuCardRenderInput,
} from "./waifuCard.svg";

export type { WaifuCardRenderInput } from "./waifuCard.svg";

const PORTRAIT_MAX_BYTES = 4 * 1024 * 1024;
const PORTRAIT_TIMEOUT_MS = 4_000;

export class WaifuCardService {
  private readonly portraitCache = new LruCache<string, Buffer>(150, 30 * 60 * 1000);

  constructor(
    private readonly fetchPortraitFn: (url: string) => Promise<Buffer | null> = async (url) => {
      const { buffer } = await fetchBufferWithLimit(url, {
        maxBytes: PORTRAIT_MAX_BYTES,
        timeoutMs: PORTRAIT_TIMEOUT_MS,
      });
      return buffer.byteLength > 0 ? buffer : null;
    },
  ) {}

  async renderCard(input: WaifuCardRenderInput): Promise<Buffer> {
    const partners = input.partners.slice(0, MAX_NPC_PARTNER_SLOTS);
    const portraitBuffers = await Promise.all(partners.map((p) => this.preparePartnerPortrait(p)));

    return mediaQueueService.imageComputeQueue.run(async () => {
      const ownerAvatar = await this.prepareOwnerAvatar(input.ownerAvatarBuffer);
      const baseSvg = buildWaifuCardBaseSvg({ ...input, partners });
      const overlaySvg = buildWaifuPortraitOverlaySvg({ ...input, partners });

      const basePng = await sharp(Buffer.from(baseSvg), {
        limitInputPixels: MAX_SAFE_IMAGE_PIXELS,
      })
        .png()
        .toBuffer();

      const layers: OverlayOptions[] = [
        {
          input: ownerAvatar,
          top: WAIFU_OWNER_AVATAR_TOP,
          left: WAIFU_OWNER_AVATAR_LEFT,
        },
      ];

      for (let i = 0; i < portraitBuffers.length; i += 1) {
        const buf = portraitBuffers[i];
        if (!buf) continue;
        const { portraitLeft, portraitTop } = getWaifuSlotCoords(i);
        layers.push({
          input: buf,
          top: portraitTop,
          left: portraitLeft,
        });
      }

      layers.push({
        input: Buffer.from(overlaySvg),
        top: 0,
        left: 0,
      });

      return sharp(basePng, { limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
        .composite(layers)
        .png()
        .toBuffer();
    });
  }

  private async prepareOwnerAvatar(avatarBuffer?: Buffer | null): Promise<Buffer> {
    const source = avatarBuffer && avatarBuffer.byteLength > 0 ? avatarBuffer : avatarService.getFallbackAvatar();
    try {
      return await createCircularAvatar(source, WAIFU_OWNER_AVATAR_SIZE);
    } catch {
      return createCircularAvatar(avatarService.getFallbackAvatar(), WAIFU_OWNER_AVATAR_SIZE);
    }
  }

  private async preparePartnerPortrait(partner: NpcPartnerEntry): Promise<Buffer> {
    let rawBuffer: Buffer | null = null;
    if (partner.imageUrl) {
      const cached = this.portraitCache.get(partner.imageUrl);
      if (cached) {
        return cached;
      }
      try {
        rawBuffer = await this.fetchPortraitFn(partner.imageUrl);
      } catch {
        rawBuffer = null;
      }
    }

    if (!rawBuffer || rawBuffer.byteLength === 0) {
      const curated = findCuratedGameCharacter(partner.name);
      rawBuffer = await renderNpcFallbackAvatarImage({
        name: partner.name,
        sourceTitle: partner.sourceTitle,
        kind: partner.kind,
        accentColor: curated?.accentColor,
      });
    }

    const maskSvg = Buffer.from(
      `<svg width="${String(WAIFU_PORTRAIT_W)}" height="${String(WAIFU_PORTRAIT_H)}" xmlns="http://www.w3.org/2000/svg"><rect width="${String(WAIFU_PORTRAIT_W)}" height="${String(WAIFU_PORTRAIT_H)}" rx="14" fill="#ffffff"/></svg>`,
    );

    try {
      const cropped = await sharp(rawBuffer, {
        animated: false,
        limitInputPixels: MAX_SAFE_IMAGE_PIXELS,
      })
        .rotate()
        .resize(WAIFU_PORTRAIT_W, WAIFU_PORTRAIT_H, { fit: "cover", position: "top" })
        .ensureAlpha()
        .composite([{ input: maskSvg, blend: "dest-in" }])
        .png()
        .toBuffer();
      if (partner.imageUrl) {
        this.portraitCache.set(partner.imageUrl, cropped);
      }
      return cropped;
    } catch {
      const fallback = await renderNpcFallbackAvatarImage({
        name: partner.name,
        sourceTitle: partner.sourceTitle,
        kind: partner.kind,
      });
      return sharp(fallback, { limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
        .resize(WAIFU_PORTRAIT_W, WAIFU_PORTRAIT_H, { fit: "cover" })
        .ensureAlpha()
        .composite([{ input: maskSvg, blend: "dest-in" }])
        .png()
        .toBuffer();
    }
  }
}

export const waifuCardService = new WaifuCardService();
