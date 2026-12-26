import { HeavyFeatureType } from "@prisma/client";

import { downloaderService } from "../../../services/media/downloader.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { uiUsage } from "../../../utils/mobileUi";
import {
  notifyProcessingOrQueued,
  sendExtractedAudioIfPresent,
  sendMediaItem,
  sendMediaItemsWithDelay,
} from "./delivery";
import { formatInstagramError, formatTikTokError, formatYoutubeError } from "./errorFormatters";
import { resolveDownloaderUrlOrReply, runDownloaderWithLimit } from "./runner";

async function handleTikTokDownloader(context: CommandContext): Promise<void> {
  const parsedUrl = await resolveDownloaderUrlOrReply(
    context,
    "tiktok",
    uiUsage("UNDUH TIKTOK", ".tt <link TikTok>", [".tt https://vt.tiktok.com/..."]),
  );
  if (!parsedUrl) return;
  const url = parsedUrl.toString();

  const execution = await runDownloaderWithLimit({
    context,
    feature: HeavyFeatureType.TIKTOK_DOWNLOAD,
    commandName: "tt",
    label: "TikTok",
    url,
    formatError: formatTikTokError,
    task: async () => {
      await notifyProcessingOrQueued(context, "media TikTok");
      const result = await downloaderService.downloadTikTok(url);

      if (result.type === "video") {
        await sendMediaItem(
          context,
          {
            buffer: result.video.buffer,
            fileName: result.video.fileName,
            mimetype: result.video.mimetype,
            mediaType: "video",
          },
          result.caption,
        );
      } else if (result.items.length === 1) {
        const firstItem = result.items[0];
        if (firstItem) {
          await sendMediaItem(context, firstItem, result.caption);
        }
      } else {
        const totalMsg =
          result.totalCount > result.items.length
            ? `Terdeteksi ${String(result.totalCount)} foto slide TikTok (mengirim maks. ${String(result.items.length)}). Mengirim satu per satu...`
            : `Terdeteksi ${String(result.items.length)} foto slide TikTok. Mengirim satu per satu...`;
        await context.reply(totalMsg);
        await sendMediaItemsWithDelay(context, result.items, 300, result.caption);
      }

      return result.audio;
    },
  });

  if (execution.ok) {
    await sendExtractedAudioIfPresent(context, execution.value);
  }
}

async function handleInstagramDownloader(context: CommandContext): Promise<void> {
  const parsedUrl = await resolveDownloaderUrlOrReply(
    context,
    "instagram",
    uiUsage("UNDUH INSTAGRAM", ".ig <link Instagram>", [".ig https://www.instagram.com/reel/..."]),
  );
  if (!parsedUrl) return;
  const url = parsedUrl.toString();

  const execution = await runDownloaderWithLimit({
    context,
    feature: HeavyFeatureType.INSTAGRAM_REELS_DOWNLOAD,
    commandName: "ig",
    label: "Instagram",
    url,
    formatError: formatInstagramError,
    task: async () => {
      await notifyProcessingOrQueued(context, "media Instagram");
      const result = await downloaderService.downloadInstagram(url);

      if (result.type === "single") {
        await sendMediaItem(context, result.item, result.caption);
      } else {
        const totalMsg =
          result.totalCount > result.items.length
            ? `Terdeteksi ${String(result.totalCount)} item Instagram (mengirim maks. ${String(result.items.length)}). Mengirim satu per satu...`
            : `Terdeteksi ${String(result.items.length)} item Instagram. Mengirim satu per satu...`;
        await context.reply(totalMsg);
        await sendMediaItemsWithDelay(context, result.items, 300, result.caption);
      }

      return result.audio;
    },
  });

  if (execution.ok) {
    await sendExtractedAudioIfPresent(context, execution.value);
  }
}

async function handleYoutubeVideoDownloader(context: CommandContext): Promise<void> {
  const parsedUrl = await resolveDownloaderUrlOrReply(
    context,
    "youtube",
    uiUsage("UNDUH YOUTUBE", ".yt <link YouTube>", [".yt https://youtu.be/...", ".ytmp4 https://youtu.be/..."]),
  );
  if (!parsedUrl) return;
  const url = parsedUrl.toString();

  const execution = await runDownloaderWithLimit({
    context,
    feature: HeavyFeatureType.YOUTUBE_VIDEO_DOWNLOAD,
    commandName: "yt",
    label: "YouTube",
    url,
    formatError: formatYoutubeError,
    task: async () => {
      const isYtMusic = parsedUrl.hostname.toLowerCase() === "music.youtube.com";
      await notifyProcessingOrQueued(
        context,
        isYtMusic ? "YouTube Music (maks. 90 menit)" : "video YouTube (maks. 1 jam, hingga 720p)",
      );
      const result = await downloaderService.downloadYoutube(url);
      await sendMediaItem(context, result, result.caption);
      return result.audio;
    },
  });

  if (execution.ok) {
    await sendExtractedAudioIfPresent(context, execution.value);
  }
}

export const shortVideoDownloaderCommands: CommandDefinition[] = [
  { name: "tt", aliases: ["tiktok"], execute: handleTikTokDownloader },
  { name: "ig", aliases: ["instagram"], execute: handleInstagramDownloader },
  { name: "yt", aliases: ["ytmp4", "ytv", "youtube"], execute: handleYoutubeVideoDownloader },
];
