import { logger } from "../../../config/logger";
import { soundStickerSenderService } from "../../../services/media/soundStickerSender.service";
import { stickerService } from "../../../services/media/sticker.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import {
  acquireAllowedStickerTarget,
  fetchValidatedMediaBuffer,
  formatStickerError,
  toStickerSourceType,
} from "./stickerHelper";

export async function handleSticker(context: CommandContext): Promise<void> {
  try {
    const target = await acquireAllowedStickerTarget(
      context,
      "Kirim/reply gambar, GIF/video pendek, atau stiker dengan command .s. Untuk stiker bersuara, gunakan .sa.",
    );
    if (!target) {
      return;
    }

    const inputBuffer = await fetchValidatedMediaBuffer(context, target, "sticker-download");
    const stickerBuffer = await stickerService.createSticker(
      inputBuffer,
      toStickerSourceType(target),
    );

    await context.socket.sendMessage(
      context.chatJid,
      {
        sticker: stickerBuffer,
        isAnimated: target.type === "video" || Boolean(target.isAnimated),
      },
      { quoted: context.message },
    );
  } catch (error: unknown) {
    logger.error(
      { err: error, commandName: "s", chatJid: context.chatJid, senderJid: context.senderJid },
      "Gagal memproses command sticker (.s)",
    );
    await context.reply(formatStickerError(error));
  }
}

export async function handleSoundSticker(context: CommandContext): Promise<void> {
  try {
    const target = await acquireAllowedStickerTarget(
      context,
      "Kirim/reply video pendek bersuara dengan command .sa.",
    );
    if (!target) {
      return;
    }

    if (target.type !== "video") {
      await context.reply(
        "Command .sa khusus untuk video bersuara. Untuk gambar atau GIF tanpa suara, gunakan .s.",
      );
      return;
    }

    const inputBuffer = await fetchValidatedMediaBuffer(
      context,
      target,
      "sound-sticker-download",
    );
    const videoSticker = await stickerService.createVideoStickerWithSound(inputBuffer);
    if (!videoSticker.hasAudio) {
      await context.reply(
        "Video/GIF ini tidak memiliki trek audio. Gunakan .s untuk stiker bergerak tanpa suara.",
      );
      return;
    }

    await soundStickerSenderService.sendSoundSticker({
      socket: context.socket,
      chatJid: context.chatJid,
      webpBuffer: videoSticker.webpBuffer,
      audioBuffer: videoSticker.audioBuffer,
      fallbackDurationSeconds: videoSticker.durationSeconds,
      quoted: context.message,
    });
  } catch (error: unknown) {
    logger.error(
      { err: error, commandName: "sa", chatJid: context.chatJid, senderJid: context.senderJid },
      "Gagal memproses command sound sticker (.sa)",
    );
    await context.reply(formatStickerError(error));
  }
}

export const stickerCoreCommands: CommandDefinition[] = [
  {
    name: "s",
    aliases: ["sticker"],
    execute: handleSticker,
  },
  {
    name: "sa",
    aliases: ["stickeraudio", "stickersound"],
    execute: handleSoundSticker,
  },
];
