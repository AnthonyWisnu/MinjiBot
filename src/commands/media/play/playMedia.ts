import { env } from "../../../config/env";
import { logger } from "../../../config/logger";
import { AppUserError } from "../../../errors/appUserError";
import { playAudioService } from "../../../services/media/playAudio.service";
import {
  youtubeSearchService,
  type YoutubeSearchResult,
} from "../../../services/media/youtubeSearch.service";
import type { CommandContext } from "../../../types/command";
import { formatDurationLimitLabel } from "../../../utils/time";
import { parseAllowedDownloaderUrl } from "../../../utils/urlValidator";
import { getPlayErrorMessage } from "./play.formatter";

const MAX_SEARCH_RESULTS = 3;
const MAX_INLINE_AUDIO_BYTES = 100 * 1024 * 1024;

export async function resolvePlayableCandidates(
  context: CommandContext,
  query: string,
): Promise<YoutubeSearchResult[]> {
  const maxDurationSec = env.MAX_YOUTUBE_MUSIC_DURATION_SEC;
  const durationMessage = `Durasi lagu maksimal ${formatDurationLimitLabel(maxDurationSec)}.`;
  const urlMatch = /https?:\/\/[^\s<>"'`]+/i.exec(query);

  if (urlMatch !== null) {
    const candidateUrl = urlMatch[0].replace(/[),.;!?]+$/, "");
    const parsedUrl = parseAllowedDownloaderUrl(candidateUrl, "youtube");
    if (!parsedUrl) {
      throw new AppUserError(
        "Command .play hanya menerima judul lagu atau link resmi YouTube / YouTube Music.",
      );
    }

    await context.reply("Mengambil audio YouTube Music, mohon tunggu...");
    const video = await youtubeSearchService.getVideoByUrl(parsedUrl);
    if (video.durationSeconds <= 0) {
      throw new AppUserError("Siaran langsung tidak didukung untuk .play.");
    }
    if (video.durationSeconds > maxDurationSec) {
      throw new AppUserError(durationMessage);
    }
    return [video];
  }

  await context.reply(`Mencari ${query}...`);
  const videos = await youtubeSearchService.searchVideos(query, MAX_SEARCH_RESULTS);
  const playableVideos = videos.filter(
    (video) => video.durationSeconds > 0 && video.durationSeconds <= maxDurationSec,
  );

  if (playableVideos.length === 0) {
    throw new AppUserError(durationMessage);
  }

  return playableVideos;
}

export async function sendPlayAudio(
  context: CommandContext,
  buffer: Buffer,
  mimetype: "audio/mpeg",
  video: YoutubeSearchResult,
): Promise<void> {
  if (buffer.byteLength <= MAX_INLINE_AUDIO_BYTES) {
    await context.socket.sendMessage(
      context.chatJid,
      {
        audio: buffer,
        mimetype,
        ptt: false,
      },
      { quoted: context.message },
    );
    return;
  }

  const sizeMb = (buffer.byteLength / (1024 * 1024)).toFixed(1);
  await context.socket.sendMessage(
    context.chatJid,
    {
      document: buffer,
      mimetype,
      fileName: createAudioFileName(video.title),
      caption: `_Ukuran audio (${sizeMb} MB) di atas 100 MB, dikirim sebagai dokumen MP3._`,
    },
    { quoted: context.message },
  );
}

export async function prepareFirstAvailableAudio(videos: YoutubeSearchResult[]): Promise<{
  audio: Awaited<ReturnType<typeof playAudioService.prepareMp3Audio>>;
  video: YoutubeSearchResult;
}> {
  let lastError: unknown;

  for (const video of videos) {
    try {
      return {
        audio: await playAudioService.prepareMp3Audio(video.url),
        video,
      };
    } catch (error: unknown) {
      lastError = error;
      logger.warn(
        {
          errorMessage: getPlayErrorMessage(error),
          videoId: video.videoId,
          title: video.title,
        },
        "Kandidat audio YouTube gagal diproses",
      );
    }
  }

  throw new Error(`Tidak ada hasil YouTube yang bisa diunduh. ${getPlayErrorMessage(lastError)}`);
}

function createAudioFileName(title: string): string {
  const slug = title
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 80);

  return `minjibot-${slug || "audio"}.mp3`;
}
