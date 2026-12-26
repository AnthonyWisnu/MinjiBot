import { logger } from "../../config/logger";
import { audioEffectService, type AudioEffectType } from "../../services/media/audioEffect.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { downloadBoundedMediaBuffer } from "../../utils/boundedMediaDownload";
import { isMediaCommandAllowed } from "../../utils/dmAccess";
import { resolveMediaTarget, type MediaTarget } from "../../utils/mediaTarget";
import { formatUserSafeError } from "../../utils/userSafeError";

const BYTES_PER_MB = 1024 * 1024;
const MAX_AUDIO_INPUT_MB = 30;

export const audioEffectCommands: CommandDefinition[] = [
  {
    name: "bass",
    execute: (context) => handleAudioEffect(context, "bass"),
  },
  {
    name: "chipmunk",
    execute: (context) => handleAudioEffect(context, "chipmunk"),
  },
  {
    name: "slowed",
    execute: (context) => handleAudioEffect(context, "slowed"),
  },
  {
    name: "nightcore",
    execute: (context) => handleAudioEffect(context, "nightcore"),
  },
  {
    name: "tovn",
    aliases: ["vn"],
    execute: (context) => handleAudioEffect(context, "tovn"),
  },
  {
    name: "robot",
    execute: (context) => handleAudioEffect(context, "robot"),
  },
  {
    name: "reverse",
    execute: (context) => handleAudioEffect(context, "reverse"),
  },
  {
    name: "fast",
    execute: (context) => handleAudioEffect(context, "fast"),
  },
  {
    name: "deep",
    execute: (context) => handleAudioEffect(context, "deep"),
  },
  {
    name: "earrape",
    execute: (context) => handleAudioEffect(context, "earrape"),
  },
  {
    name: "smooth",
    execute: (context) => handleAudioEffect(context, "smooth"),
  },
  {
    name: "tomp3",
    aliases: ["toaudio"],
    execute: (context) => handleAudioEffect(context, "tomp3"),
  },
];

async function handleAudioEffect(context: CommandContext, effect: AudioEffectType): Promise<void> {
  try {
    if (!(await isMediaCommandAllowed(context))) {
      context.markFailed?.("rejected");
      await context.reply(
        "Fitur ini hanya tersedia di grup aktif atau chat pribadi anggota grup aktif.",
      );
      return;
    }

    const target = resolveMediaTarget(context, ["audio", "video"]);
    if (!target) {
      context.markFailed?.("rejected");
      await context.reply(
        `Reply audio, voice note, atau video pendek dengan perintah *.${context.commandName}*.`,
      );
      return;
    }

    if (target.fileLength && target.fileLength > MAX_AUDIO_INPUT_MB * BYTES_PER_MB) {
      context.markFailed?.("rejected");
      await context.reply(`Ukuran media maksimal ${String(MAX_AUDIO_INPUT_MB)} MB.`);
      return;
    }

    const inputBuffer = await downloadTargetMedia(context, target);

    if (inputBuffer.byteLength > MAX_AUDIO_INPUT_MB * BYTES_PER_MB) {
      context.markFailed?.("rejected");
      await context.reply(`Ukuran media maksimal ${String(MAX_AUDIO_INPUT_MB)} MB.`);
      return;
    }

    const result = await audioEffectService.applyEffect(inputBuffer, effect);

    await context.socket.sendMessage(
      context.chatJid,
      {
        audio: result.buffer,
        mimetype: result.mimetype,
        fileName: result.fileName,
        ptt: Boolean(result.ptt),
      },
      { quoted: context.message },
    );
  } catch (error: unknown) {
    context.markFailed?.("error");
    logger.error({ error, effect, chatJid: context.chatJid }, "Gagal memproses audio effect");
    await context.reply(formatUserSafeError(error, "Gagal memproses audio. Pastikan file valid."));
  }
}

async function downloadTargetMedia(context: CommandContext, target: MediaTarget): Promise<Buffer> {
  return downloadBoundedMediaBuffer(target.message, MAX_AUDIO_INPUT_MB * BYTES_PER_MB, {
    logger: logger.child({ module: "audio-fx-download" }),
    reuploadRequest: context.socket.updateMediaMessage,
    errorMessage: `Ukuran media maksimal ${String(MAX_AUDIO_INPUT_MB)} MB.`,
  });
}
