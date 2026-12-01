import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp, { type OverlayOptions } from "sharp";

import { mediaQueueService } from "../../utils/boundedQueue";
import { MAX_SAFE_IMAGE_PIXELS } from "../../utils/imageSafety";
import { clampText, escapeXml, stripInvalidXmlChars } from "../../utils/xml";
import {
  AVATAR_SIZE,
  BANNER_H,
  BANNER_W,
  createCircularAvatar,
  EVENTS_DIR,
  SCENE_THEMES,
  type EventBannerInput,
  type EventBannerScene,
  type SultanBlackCardInput,
} from "./banner/eventBanner.catalog";
import { renderSultanBlackCardImage } from "./banner/sultanCard.helper";

export type { EventBannerScene, EventBannerInput, SultanBlackCardInput };

export class EventBannerService {
  private readonly bgCache = new Map<EventBannerScene, Buffer>();

  private async loadSceneBackground(scene: EventBannerScene): Promise<Buffer> {
    const cached = this.bgCache.get(scene);
    if (cached) return cached;

    const theme = SCENE_THEMES[scene];
    const fullPath = path.join(EVENTS_DIR, theme.fileName);

    try {
      const fileBuf = await readFile(fullPath);
      const resized = await sharp(fileBuf, {
        animated: false,
        limitInputPixels: MAX_SAFE_IMAGE_PIXELS,
      })
        .resize(BANNER_W, BANNER_H, { fit: "cover" })
        .jpeg({ quality: 84 })
        .toBuffer();
      this.bgCache.set(scene, resized);
      return resized;
    } catch {
      const fallbackSvg = Buffer.from(
        [
          `<svg width="${String(BANNER_W)}" height="${String(BANNER_H)}" xmlns="http://www.w3.org/2000/svg">`,
          `  <defs>`,
          `    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">`,
          `      <stop offset="0%" stop-color="${theme.fallbackStart}"/>`,
          `      <stop offset="100%" stop-color="${theme.fallbackEnd}"/>`,
          `    </linearGradient>`,
          `  </defs>`,
          `  <rect width="720" height="450" fill="url(#bg)"/>`,
          `  <circle cx="620" cy="95" r="170" fill="${theme.ringColor}" opacity="0.14"/>`,
          `  <circle cx="120" cy="360" r="140" fill="${theme.ribbonBg}" opacity="0.14"/>`,
          `</svg>`,
        ].join("\n"),
      );
      const rendered = await sharp(fallbackSvg, { limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
        .jpeg({ quality: 84 })
        .toBuffer();
      this.bgCache.set(scene, rendered);
      return rendered;
    }
  }

  async renderEventBanner(input: EventBannerInput): Promise<Buffer> {
    const theme = SCENE_THEMES[input.scene];
    const safeHeadline = escapeXml(clampText(stripInvalidXmlChars(input.headline), 30, ""));
    const safeSubject = escapeXml(clampText(stripInvalidXmlChars(input.subjectName), 28, ""));
    const safeDetails = input.details
      .slice(0, 3)
      .map((line) => escapeXml(clampText(stripInvalidXmlChars(line), 44, "")));

    return mediaQueueService.imageComputeQueue.run(async () => {
      const bg = await this.loadSceneBackground(input.scene);
      let circularAvatar: Buffer | null = null;
      if (input.avatarBuffer && input.avatarBuffer.byteLength > 0) {
        try {
          circularAvatar = await createCircularAvatar(input.avatarBuffer, AVATAR_SIZE);
        } catch {
          circularAvatar = null;
        }
      }

      const detailY = [248, 286, 324];
      const detailNodes = safeDetails
        .map(
          (line, idx) =>
            `  <text x="242" y="${String(detailY[idx] ?? 324)}" font-family="DejaVu Sans, Arial, sans-serif" font-size="20" font-weight="bold" fill="#F1F5F9">${line}</text>`,
        )
        .join("\n");

      const avatarCenterX = 122;
      const avatarCenterY = 225;

      const overlaySvg = Buffer.from(
        [
          `<svg width="${String(BANNER_W)}" height="${String(BANNER_H)}" xmlns="http://www.w3.org/2000/svg">`,
          `  <defs>`,
          `    <linearGradient id="scrim" x1="0%" y1="0%" x2="100%" y2="0%">`,
          `      <stop offset="0%" stop-color="#050811" stop-opacity="0.82"/>`,
          `      <stop offset="65%" stop-color="#050811" stop-opacity="0.72"/>`,
          `      <stop offset="100%" stop-color="#050811" stop-opacity="0.48"/>`,
          `    </linearGradient>`,
          `  </defs>`,
          `  <rect width="720" height="450" fill="url(#scrim)"/>`,
          `  <rect x="0" y="0" width="720" height="48" fill="${theme.ribbonBg}"/>`,
          `  <circle cx="24" cy="24" r="7" fill="${theme.ribbonFg}"/>`,
          `  <text x="44" y="31" font-family="DejaVu Sans, Arial, sans-serif" font-size="18" font-weight="bold" fill="${theme.ribbonFg}" letter-spacing="1.2">${escapeXml(theme.ribbonText)}</text>`,
          `  <rect x="24" y="68" width="672" height="316" rx="20" fill="#090D18" fill-opacity="0.62" stroke="${theme.ringColor}" stroke-width="2" stroke-opacity="0.75"/>`,
          `  <circle cx="${String(avatarCenterX)}" cy="${String(avatarCenterY)}" r="${String(AVATAR_SIZE / 2 + 8)}" fill="none" stroke="${theme.ringColor}" stroke-width="5"/>`,
          `  <circle cx="${String(avatarCenterX)}" cy="${String(avatarCenterY)}" r="${String(AVATAR_SIZE / 2)}" fill="#1E293B"/>`,
          !circularAvatar
            ? `  <text x="${String(avatarCenterX)}" y="${String(avatarCenterY + 14)}" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="42" font-weight="bold" fill="${theme.accentColor}">MB</text>`
            : "",
          `  <text x="242" y="138" font-family="DejaVu Sans, Arial, sans-serif" font-size="34" font-weight="bold" fill="#FFFFFF">${safeHeadline}</text>`,
          `  <rect x="242" y="152" width="420" height="3" fill="${theme.ringColor}" opacity="0.85"/>`,
          `  <text x="242" y="196" font-family="DejaVu Sans, Arial, sans-serif" font-size="25" font-weight="bold" fill="${theme.accentColor}">${safeSubject}</text>`,
          detailNodes,
          `  <rect x="0" y="406" width="720" height="44" fill="#020617" fill-opacity="0.92"/>`,
          `  <rect x="0" y="406" width="720" height="2" fill="${theme.ringColor}"/>`,
          `  <text x="360" y="434" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="15" font-weight="bold" fill="#E2E8F0" letter-spacing="0.8">${escapeXml(theme.tickerText)}</text>`,
          `</svg>`,
        ]
          .filter((line) => line.length > 0)
          .join("\n"),
      );

      const layers: OverlayOptions[] = [{ input: overlaySvg, top: 0, left: 0 }];
      if (circularAvatar) {
        layers.push({
          input: circularAvatar,
          top: avatarCenterY - AVATAR_SIZE / 2,
          left: avatarCenterX - AVATAR_SIZE / 2,
        });
      }

      return sharp(bg, { limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
        .composite(layers)
        .jpeg({ quality: 82 })
        .toBuffer();
    });
  }

  renderSultanBlackCard(input: SultanBlackCardInput): Promise<Buffer> {
    return renderSultanBlackCardImage(input);
  }
}

export const eventBannerService = new EventBannerService();
