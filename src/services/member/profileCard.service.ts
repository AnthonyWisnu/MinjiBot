import sharp from "sharp";

import { mediaQueueService } from "../../utils/boundedQueue";
import { MAX_SAFE_IMAGE_PIXELS } from "../../utils/imageSafety";
import { avatarService } from "../media/avatar.service";
import type { ProfileView } from "./memberProfileView.service";
import { buildProfileCardSvg } from "./profileCard.formatter";
import { getProfileThemeSpec, type ProfileThemeId } from "./profileThemes";

export interface ProfileCardInput {
  view: ProfileView;
  label: string;
  phone: string;
  role: string;
  isSuperOwner?: boolean;
  avatarBuffer?: Buffer | null;
  themeId?: ProfileThemeId | null;
  featuredPet?: { label: string; level: number } | null;
  customTitle?: string | null;
  groupRank?: number | null;
  netWorth?: bigint | null;
  partnerLabel?: string | null;
}

export class ProfileCardService {
  async generateCard(input: ProfileCardInput): Promise<Buffer> {
    return mediaQueueService.imageComputeQueue.run(async () => {
      const theme = getProfileThemeSpec(input.themeId);
      const circularAvatar = await this.prepareCircularAvatar(input.avatarBuffer);
      const svg = buildProfileCardSvg(input, theme);

      const cardBaseBuffer = await sharp(Buffer.from(svg), {
        limitInputPixels: MAX_SAFE_IMAGE_PIXELS,
      })
        .png()
        .toBuffer();

      return sharp(cardBaseBuffer, { limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
        .composite([{ input: circularAvatar, top: 80, left: 55 }])
        .png()
        .toBuffer();
    });
  }

  private async prepareCircularAvatar(avatarBuffer?: Buffer | null): Promise<Buffer> {
    const sourceBuffer = avatarBuffer ?? avatarService.getFallbackAvatar();
    const AVATAR_SIZE = 150;
    const circleMaskSvg = Buffer.from(
      `<svg width="${String(AVATAR_SIZE)}" height="${String(AVATAR_SIZE)}"><circle cx="${String(AVATAR_SIZE / 2)}" cy="${String(AVATAR_SIZE / 2)}" r="${String(AVATAR_SIZE / 2)}" fill="white" /></svg>`,
    );

    try {
      return await sharp(sourceBuffer, { limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
        .resize(AVATAR_SIZE, AVATAR_SIZE, { fit: "cover" })
        .composite([{ input: circleMaskSvg, blend: "dest-in" }])
        .png()
        .toBuffer();
    } catch {
      // Fallback ke placeholder vektor jika avatar gagal didekode
    }

    const fallbackSvg = Buffer.from(
      `<svg width="${String(AVATAR_SIZE)}" height="${String(AVATAR_SIZE)}" xmlns="http://www.w3.org/2000/svg">
        <circle cx="${String(AVATAR_SIZE / 2)}" cy="${String(AVATAR_SIZE / 2)}" r="${String(AVATAR_SIZE / 2)}" fill="#334155" />
        <circle cx="${String(AVATAR_SIZE / 2)}" cy="55" r="28" fill="#94A3B8" />
        <path d="M 35 125 A 40 40 0 0 1 115 125 Z" fill="#94A3B8" />
      </svg>`,
    );
    return sharp(fallbackSvg, { limitInputPixels: MAX_SAFE_IMAGE_PIXELS }).png().toBuffer();
  }
}

export const profileCardService = new ProfileCardService();
