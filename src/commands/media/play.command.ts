import { HeavyFeatureType } from "@prisma/client";

import { logger } from "../../config/logger";
import { lastPlayedService } from "../../services/media/lastPlayed.service";
import { playAudioService } from "../../services/media/playAudio.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { executeWithHeavyFeatureLimit } from "./heavyFeatureHelper";
import { formatPlayError, formatYoutubeResult } from "./play/play.formatter";
import {
  prepareFirstAvailableAudio,
  resolvePlayableCandidates,
  sendPlayAudio,
} from "./play/playMedia";

export const playCommands: CommandDefinition[] = [
  {
    name: "play",
    aliases: ["ytmp3", "yta"],
    execute: handlePlay,
  },
];

async function handlePlay(context: CommandContext): Promise<void> {
  const query = context.argsText.trim();
  if (!query) {
    context.markFailed?.("rejected");
    await context.reply("Format salah.\nGunakan: *.play <nama lagu / link YouTube Music>*");
    return;
  }

  try {
    await executeWithHeavyFeatureLimit(context, HeavyFeatureType.PLAY_SONG, async () => {
      const candidates = await resolvePlayableCandidates(context, query);

      let tempDir: string | undefined;
      try {
        const result = await prepareFirstAvailableAudio(candidates);
        tempDir = result.audio.tempDir;

        await sendPlayAudio(context, result.audio.buffer, result.audio.mimetype, result.video);

        lastPlayedService.setLastPlayed({
          chatJid: context.chatJid,
          title: result.video.title,
          artist: result.video.channelTitle,
        });

        await context.reply(formatYoutubeResult(result.video));
      } finally {
        if (tempDir) {
          await playAudioService.cleanup(tempDir);
        }
      }
    });
  } catch (error: unknown) {
    context.markFailed?.("error");
    logger.error(
      {
        err: error,
        commandName: "play",
        query,
        chatJid: context.chatJid,
        senderJid: context.senderJid,
      },
      "Gagal memproses command play",
    );
    await context.reply(formatPlayError(error));
  }
}
