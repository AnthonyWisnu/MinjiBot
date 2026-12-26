import { HeavyFeatureType } from "@prisma/client";

import { downloaderService } from "../../../services/media/downloader.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { uiUsage } from "../../../utils/mobileUi";
import { parseAllowedDownloaderUrl } from "../../../utils/urlValidator";
import {
  notifyProcessingOrQueued,
  sendExtractedAudioIfPresent,
  sendMediaItem,
  sendMediaItemsWithDelay,
} from "./delivery";
import { formatGitCloneError, formatPinterestError } from "./errorFormatters";
import { resolveDownloaderUrlOrReply, runDownloaderWithLimit } from "./runner";

async function handlePinterestDownloader(context: CommandContext): Promise<void> {
  const rawInput = context.argsText.trim();
  if (!rawInput) {
    await context.reply(
      uiUsage("PINTEREST", ".pin <kata kunci atau link Pinterest>", [
        ".pin pemandangan gunung",
        ".pin https://pin.it/...",
      ]),
    );
    return;
  }

  const urlMatch = /https?:\/\/[^\s<>"'`]+/i.exec(rawInput);
  let targetUrl: string | null = null;

  if (urlMatch !== null) {
    const candidateUrl = urlMatch[0].replace(/[),.;!?]+$/, "");
    const parsedUrl = parseAllowedDownloaderUrl(candidateUrl, "pinterest");
    if (!parsedUrl) {
      await context.reply(
        uiUsage("PINTEREST", ".pin <kata kunci atau link Pinterest>", [
          ".pin pemandangan gunung",
          ".pin https://pin.it/...",
        ]),
      );
      return;
    }
    targetUrl = parsedUrl.toString();
  } else if (rawInput.length > 100) {
    await context.reply("Kata kunci pencarian Pinterest terlalu panjang (maks. 100 karakter).");
    return;
  }

  const execution = await runDownloaderWithLimit({
    context,
    feature: HeavyFeatureType.PINTEREST_DOWNLOAD,
    commandName: "pin",
    label: "Pinterest",
    url: targetUrl ?? rawInput,
    formatError: formatPinterestError,
    task: async () => {
      if (targetUrl !== null) {
        await notifyProcessingOrQueued(context, "media Pinterest");
        const result = await downloaderService.downloadPinterest(targetUrl);
        await sendMediaItem(context, result, result.caption);
        return result.audio;
      }
      await notifyProcessingOrQueued(context, `3 foto Pinterest "${rawInput}"`);
      const items = await downloaderService.searchPinterest(rawInput, 3);
      await sendMediaItemsWithDelay(context, items);
      return undefined;
    },
  });

  if (execution.ok) {
    await sendExtractedAudioIfPresent(context, execution.value);
  }
}

async function handleGitCloneDownloader(context: CommandContext): Promise<void> {
  const parsedUrl = await resolveDownloaderUrlOrReply(
    context,
    "github",
    uiUsage("UNDUH REPOSITORY GITHUB", ".gitclone <link GitHub>", [".gitclone https://github.com/user/repo"]),
  );
  if (!parsedUrl) return;
  const url = parsedUrl.toString();

  await runDownloaderWithLimit({
    context,
    feature: HeavyFeatureType.GITCLONE_DOWNLOAD,
    commandName: "gitclone",
    label: "GitClone",
    url,
    formatError: formatGitCloneError,
    task: async () => {
      await notifyProcessingOrQueued(context, "arsip ZIP repository GitHub");
      const result = await downloaderService.downloadGitClone(url);
      const sizeMb = (result.buffer.byteLength / (1024 * 1024)).toFixed(2);

      await context.socket.sendMessage(
        context.chatJid,
        {
          document: result.buffer,
          mimetype: result.mimetype,
          fileName: result.fileName,
          caption: `Repository: *${result.repoFullName}* (${result.branch})\nUkuran: ${sizeMb} MB`,
        },
        { quoted: context.message },
      );
    },
  });
}

export const pinAndGitDownloaderCommands: CommandDefinition[] = [
  { name: "pin", aliases: ["pinterest"], execute: handlePinterestDownloader },
  { name: "gitclone", execute: handleGitCloneDownloader },
];
