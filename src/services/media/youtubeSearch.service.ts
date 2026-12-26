import yts from "yt-search";

import { logger } from "../../config/logger";
import { AppUserError } from "../../errors/appUserError";
import {
  formatSecondsToDurationText,
  lookupYouTubeViaYtDlp,
  searchYouTubeViaInnertube,
  type YoutubeSearchResult,
} from "./youtubeSearch.helper";

export type { YoutubeSearchResult };

export interface YoutubeSearchServiceDeps {
  innertubeSearch?: (query: string) => Promise<YoutubeSearchResult[]>;
  ytsSearch?: (query: string) => Promise<YoutubeSearchResult[]>;
  ytsLookupById?: (videoId: string) => Promise<YoutubeSearchResult | null>;
  ytDlpLookup?: (target: string, includeCookies?: boolean) => Promise<YoutubeSearchResult[]>;
}

const DEFAULT_DEPS: Required<YoutubeSearchServiceDeps> = {
  innertubeSearch: (query) => searchYouTubeViaInnertube(query),
  ytsSearch: async (query) => {
    const res = await yts(query);
    return res.videos.map((video) => ({
      channelTitle: video.author.name,
      durationSeconds: video.seconds,
      durationText: video.timestamp || formatSecondsToDurationText(video.seconds),
      title: video.title,
      url: video.url,
      videoId: video.videoId,
    }));
  },
  ytsLookupById: async (videoId) => {
    const video = await yts({ videoId });
    if (!video.videoId || !video.title) return null;
    return {
      channelTitle: video.author.name,
      durationSeconds: video.seconds,
      durationText: video.timestamp || formatSecondsToDurationText(video.seconds),
      title: video.title,
      url: video.url,
      videoId: video.videoId,
    };
  },
  ytDlpLookup: (target, includeCookies = false) => lookupYouTubeViaYtDlp(target, includeCookies),
};

export function extractYoutubeVideoId(url: URL): string | null {
  const host = url.hostname.toLowerCase();
  if (host === "youtu.be") {
    return url.pathname.split("/").find(Boolean) ?? null;
  }

  const vParam = url.searchParams.get("v")?.trim();
  if (vParam) {
    return vParam;
  }

  const parts = url.pathname.split("/").filter(Boolean);
  if ((parts[0] === "shorts" || parts[0] === "embed" || parts[0] === "live") && parts[1]) {
    return parts[1];
  }

  return null;
}

export class YoutubeSearchService {
  private readonly deps: Required<YoutubeSearchServiceDeps>;

  constructor(deps: YoutubeSearchServiceDeps = {}) {
    this.deps = { ...DEFAULT_DEPS, ...deps };
  }

  async searchVideos(query: string, limit: number): Promise<YoutubeSearchResult[]> {
    const normalizedQuery = query.trim();
    if (!normalizedQuery) {
      throw new AppUserError("Judul lagu tidak boleh kosong. Contoh: *.play evaluasi hindia*");
    }

    const startedAt = Date.now();
    let videos = await this.trySearchProviders(normalizedQuery, limit);
    videos = videos.slice(0, limit);

    if (videos.length === 0) {
      throw new AppUserError("Lagu atau video tidak ditemukan. Coba gunakan kata kunci yang lebih spesifik.");
    }

    logger.info(
      {
        elapsedMs: Date.now() - startedAt,
        query: normalizedQuery,
        resultCount: videos.length,
      },
      "Pencarian YouTube selesai",
    );

    return videos;
  }

  async getVideoByUrl(url: URL): Promise<YoutubeSearchResult> {
    const videoId = extractYoutubeVideoId(url);
    if (!videoId) {
      throw new AppUserError("Link YouTube Music / YouTube tidak valid.");
    }

    const startedAt = Date.now();
    const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;

    let resolved: YoutubeSearchResult | null = null;
    try {
      const candidates = await this.deps.innertubeSearch(watchUrl);
      resolved = candidates.find((item) => item.videoId === videoId) ?? null;
    } catch (err: unknown) {
      logger.warn({ err, videoId }, "Innertube lookup gagal, mencoba fallback yt-search");
    }

    if (!resolved) {
      try {
        resolved = await this.deps.ytsLookupById(videoId);
      } catch (err: unknown) {
        logger.warn({ err, videoId }, "yt-search lookup gagal, mencoba fallback yt-dlp");
      }
    }

    if (!resolved) {
      try {
        const ytdlpItems = await this.deps.ytDlpLookup(watchUrl, true);
        resolved = ytdlpItems[0] ?? null;
      } catch (err: unknown) {
        logger.warn({ err, videoId }, "yt-dlp lookup metadata YouTube gagal");
      }
    }

    if (!resolved) {
      throw new AppUserError("Video YouTube tidak ditemukan atau tidak tersedia untuk diputar.");
    }

    logger.info(
      {
        elapsedMs: Date.now() - startedAt,
        videoId,
      },
      "Lookup metadata YouTube selesai",
    );

    return resolved;
  }

  private async trySearchProviders(query: string, limit: number): Promise<YoutubeSearchResult[]> {
    try {
      const innertubeResults = await this.deps.innertubeSearch(query);
      if (innertubeResults.length > 0) {
        return innertubeResults;
      }
    } catch (err: unknown) {
      logger.warn({ err, query }, "Innertube search gagal, mencoba fallback yt-search");
    }

    try {
      const ytsResults = await this.deps.ytsSearch(query);
      if (ytsResults.length > 0) {
        return ytsResults;
      }
    } catch (err: unknown) {
      logger.warn({ err, query }, "yt-search gagal, mencoba fallback yt-dlp search");
    }

    try {
      return await this.deps.ytDlpLookup(`ytsearch${String(Math.max(1, limit))}:${query}`, false);
    } catch (err: unknown) {
      logger.warn({ err, query }, "yt-dlp search fallback gagal");
      return [];
    }
  }
}

export const youtubeSearchService = new YoutubeSearchService();
