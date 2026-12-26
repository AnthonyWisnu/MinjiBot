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
import { formatFacebookError, formatThreadsError, formatTwitterError } from "./errorFormatters";
import { resolveDownloaderUrlOrReply, runDownloaderWithLimit } from "./runner";

async function handleTwitterDownloader(context: CommandContext): Promise<void> {
  const parsedUrl = await resolveDownloaderUrlOrReply(
    context,
    "twitter",
    uiUsage("UNDUH X / TWITTER", ".x <link X / Twitter>", [".x https://x.com/..."]),
  );
  if (!parsedUrl) return;
  const url = parsedUrl.toString();

  const execution = await runDownloaderWithLimit({
    context,
    feature: HeavyFeatureType.TWITTER_DOWNLOAD,
    commandName: "x",
    label: "X (Twitter)",
    url,
    formatError: formatTwitterError,
    task: async () => {
      await notifyProcessingOrQueued(context, "media X (Twitter)");
      const result = await downloaderService.downloadTwitter(url);

      if (result.type === "single") {
        await sendMediaItem(context, result.item, result.caption);
        return result.audio;
      }

      const videoCount = result.items.filter((it) => it.mediaType === "video").length;
      const imageCount = result.items.filter((it) => it.mediaType === "image").length;

      let detail = "";
      if (videoCount > 0 && imageCount > 0) {
        detail = ` (${String(videoCount)} video, ${String(imageCount)} foto)`;
      } else if (videoCount > 0) {
        detail = ` (${String(videoCount)} video)`;
      } else if (imageCount > 0) {
        detail = ` (${String(imageCount)} foto)`;
      }

      const totalMsg =
        result.totalCount > result.items.length
          ? `Terdeteksi ${String(result.totalCount)} media X (Twitter)${detail} (mengirim maks. ${String(result.items.length)}). Mengirim satu per satu...`
          : `Terdeteksi ${String(result.items.length)} media X (Twitter)${detail}. Mengirim satu per satu...`;

      await context.reply(totalMsg);
      await sendMediaItemsWithDelay(context, result.items, 300, result.caption);
      return result.audio;
    },
  });

  if (execution.ok) {
    await sendExtractedAudioIfPresent(context, execution.value);
  }
}

async function handleFacebookDownloader(context: CommandContext): Promise<void> {
  const parsedUrl = await resolveDownloaderUrlOrReply(
    context,
    "facebook",
    uiUsage("UNDUH FACEBOOK", ".facebook <link Facebook>", [".fb https://fb.watch/..."]),
  );
  if (!parsedUrl) return;
  const url = parsedUrl.toString();

  const execution = await runDownloaderWithLimit({
    context,
    feature: HeavyFeatureType.FACEBOOK_DOWNLOAD,
    commandName: "facebook",
    label: "Facebook",
    url,
    formatError: formatFacebookError,
    task: async () => {
      await notifyProcessingOrQueued(context, "video Facebook");
      const result = await downloaderService.downloadFacebook(url);
      await sendMediaItem(context, result, result.caption);
      return result.audio;
    },
  });

  if (execution.ok) {
    await sendExtractedAudioIfPresent(context, execution.value);
  }
}

async function handleThreadsDownloader(context: CommandContext): Promise<void> {
  const parsedUrl = await resolveDownloaderUrlOrReply(
    context,
    "threads",
    uiUsage("UNDUH THREADS", ".threads <link Threads>", [".threads https://www.threads.net/..."]),
  );
  if (!parsedUrl) return;
  const url = parsedUrl.toString();

  const execution = await runDownloaderWithLimit({
    context,
    feature: HeavyFeatureType.THREADS_DOWNLOAD,
    commandName: "threads",
    label: "Threads",
    url,
    formatError: formatThreadsError,
    task: async () => {
      await notifyProcessingOrQueued(context, "media Threads");
      const result = await downloaderService.downloadThreads(url);
      if (result.type === "single") {
        await sendMediaItem(context, result.item, result.caption);
      } else {
        await context.reply(
          `Terdeteksi ${String(result.items.length)} media Threads. Mengirim satu per satu...`,
        );
        await sendMediaItemsWithDelay(context, result.items, 300, result.caption);
      }
      return result.audio;
    },
  });

  if (execution.ok) {
    await sendExtractedAudioIfPresent(context, execution.value);
  }
}

export const socialMediaDownloaderCommands: CommandDefinition[] = [
  { name: "x", aliases: ["twt"], execute: handleTwitterDownloader },
  { name: "facebook", aliases: ["fb"], execute: handleFacebookDownloader },
  { name: "threads", execute: handleThreadsDownloader },
];
