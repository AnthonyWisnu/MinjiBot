import { HeavyFeatureType } from "@prisma/client";
import type { TenantFeatureKey } from "../../types/feature";

/**
 * Biaya limit per fitur berat (LOG-03 & LOG-04).
 * Seluruh 14 fitur berat didefinisikan secara eksplisit tanpa Partial<>.
 */
export const HEAVY_FEATURE_COST: Record<HeavyFeatureType, number> = {
  [HeavyFeatureType.TIKTOK_DOWNLOAD]: 1,
  [HeavyFeatureType.INSTAGRAM_REELS_DOWNLOAD]: 1,
  [HeavyFeatureType.INSTAGRAM_STORY_DOWNLOAD]: 1,
  [HeavyFeatureType.YOUTUBE_VIDEO_DOWNLOAD]: 1,
  [HeavyFeatureType.HD_AI_PHOTO]: 1,
  [HeavyFeatureType.HD_AI_PHOTO_DOCUMENT]: 1,
  [HeavyFeatureType.PLAY_SONG]: 1,
  [HeavyFeatureType.SONG_LYRICS]: 1,
  [HeavyFeatureType.TWITTER_DOWNLOAD]: 1,
  [HeavyFeatureType.PINTEREST_DOWNLOAD]: 1,
  [HeavyFeatureType.FACEBOOK_DOWNLOAD]: 1,
  [HeavyFeatureType.THREADS_DOWNLOAD]: 1,
  [HeavyFeatureType.GITCLONE_DOWNLOAD]: 1,
  [HeavyFeatureType.AI_CHAT]: 1,
};

export const HEAVY_FEATURE_TENANT_KEY: Record<HeavyFeatureType, TenantFeatureKey | null> = {
  [HeavyFeatureType.TIKTOK_DOWNLOAD]: "downloader",
  [HeavyFeatureType.INSTAGRAM_REELS_DOWNLOAD]: "downloader",
  [HeavyFeatureType.INSTAGRAM_STORY_DOWNLOAD]: "downloader",
  [HeavyFeatureType.YOUTUBE_VIDEO_DOWNLOAD]: "downloader",
  [HeavyFeatureType.HD_AI_PHOTO]: "hd",
  [HeavyFeatureType.HD_AI_PHOTO_DOCUMENT]: "hd",
  [HeavyFeatureType.PLAY_SONG]: "downloader",
  [HeavyFeatureType.SONG_LYRICS]: "downloader",
  [HeavyFeatureType.TWITTER_DOWNLOAD]: "downloader",
  [HeavyFeatureType.PINTEREST_DOWNLOAD]: "downloader",
  [HeavyFeatureType.FACEBOOK_DOWNLOAD]: "downloader",
  [HeavyFeatureType.THREADS_DOWNLOAD]: "downloader",
  [HeavyFeatureType.GITCLONE_DOWNLOAD]: "downloader",
  [HeavyFeatureType.AI_CHAT]: null,
};

export function getFeatureCost(feature: HeavyFeatureType): number {
  return HEAVY_FEATURE_COST[feature];
}

export function getFeatureTenantKey(feature: HeavyFeatureType): TenantFeatureKey | null {
  return HEAVY_FEATURE_TENANT_KEY[feature];
}
