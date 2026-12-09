import type { proto, WAMessage } from "@whiskeysockets/baileys";

import { logger } from "../../../config/logger";
import { soundStickerSenderService } from "../../../services/media/soundStickerSender.service";
import {
  getCachedAudioSticker,
  setPendingUserSoundClip,
} from "../../../services/media/sticker/soundStickerStore";
import { stickerService } from "../../../services/media/sticker.service";
import type { CommandContext } from "../../../types/command";
import { downloadBoundedMediaBuffer } from "../../../utils/boundedMediaDownload";
import { getBotCanonicalJids, normalizeUserJid } from "../../../utils/jid";
import {
  extractSoundStickerPayloads,
  resolveDirectMediaTarget,
  resolveMediaTarget,
  resolveQuotedMediaTarget,
  type MediaTarget,
  type MediaTargetType,
} from "../../../utils/mediaTarget";
import { fetchValidatedMediaBuffer } from "./stickerHelper";

const MAX_SOUND_CLIP_DOWNLOAD_BYTES = 10 * 1024 * 1024;

function buildQuotedMessageKey(context: CommandContext): WAMessage["key"] {
  const botJids = getBotCanonicalJids(context.socket);
  const quotedParticipant = context.quoted?.participantJid
    ? normalizeUserJid(context.quoted.participantJid)
    : null;
  const isFromMe = quotedParticipant !== null && botJids.has(quotedParticipant);
  return {
    remoteJid: context.chatJid,
    id: context.quoted?.id,
    fromMe: isFromMe,
    participant: context.quoted?.participantJid,
  };
}

function resolveCachedQuotedStickerTarget(
  context: CommandContext,
  allowedTypes: readonly MediaTargetType[],
): MediaTarget | null {
  if (!allowedTypes.includes("sticker") || !context.quoted?.id) return null;
  const cached = getCachedAudioSticker(context.chatJid, context.quoted.id);
  if (!cached?.stickerMessage) return null;
  return {
    type: "sticker",
    isAnimated: Boolean(cached.stickerMessage.isAnimated),
    mimetype: cached.stickerMessage.mimetype ?? undefined,
    message: {
      key: buildQuotedMessageKey(context),
      message: { stickerMessage: cached.stickerMessage },
    },
  };
}

export function resolveStickerTargetWithCache(context: CommandContext): MediaTarget | null {
  return (
    resolveMediaTarget(context, ["sticker"]) ??
    resolveCachedQuotedStickerTarget(context, ["sticker"])
  );
}

export function findAttachedAudioForSticker(
  context: CommandContext,
  target: MediaTarget,
): { audioMessage: proto.Message.IAudioMessage; key: WAMessage["key"] } | null {
  const inline = extractSoundStickerPayloads(target.message.message)?.audioMessage;
  if (inline) {
    return { audioMessage: inline, key: target.message.key };
  }

  const candidateMsgId = target.message.key.id ?? context.quoted?.id;
  const cached = getCachedAudioSticker(context.chatJid, candidateMsgId);
  if (cached?.audioMessage) {
    return { audioMessage: cached.audioMessage, key: target.message.key };
  }
  return null;
}

export async function downloadSoundStickerAudio(
  context: CommandContext,
  target: MediaTarget,
  moduleName: string,
): Promise<{ audioBuffer?: Buffer; hadAudioMetadata: boolean }> {
  const attached = findAttachedAudioForSticker(context, target);
  if (!attached) {
    return { audioBuffer: undefined, hadAudioMetadata: false };
  }

  try {
    const audioBuffer = await downloadBoundedMediaBuffer(
      {
        key: attached.key,
        message: { audioMessage: attached.audioMessage },
      },
      MAX_SOUND_CLIP_DOWNLOAD_BYTES,
      {
        logger: logger.child({ module: `${moduleName}-audio` }),
        reuploadRequest: context.socket.updateMediaMessage,
        errorMessage: "Ukuran trek audio sound sticker melebihi 10 MB.",
      },
    );
    return { audioBuffer, hadAudioMetadata: true };
  } catch (error: unknown) {
    logger.warn(
      { err: error, chatJid: context.chatJid, messageId: attached.key.id },
      "Gagal mengunduh trek audio pada Sound Sticker, fallback ke media visual",
    );
    return { audioBuffer: undefined, hadAudioMetadata: true };
  }
}

export function resolveVisualAndQuotedAudioTargets(context: CommandContext): {
  visualTarget: MediaTarget | null;
  audioTarget: MediaTarget | null;
} {
  const visualTarget = resolveDirectMediaTarget(context, ["video", "image", "sticker"]);
  if (!visualTarget || !context.quoted?.message || !context.quoted.id) {
    return { visualTarget: null, audioTarget: null };
  }

  const quotedAudio = resolveQuotedMediaTarget(context, ["audio", "video", "sticker"]);
  if (quotedAudio) {
    return { visualTarget, audioTarget: quotedAudio };
  }

  const cached = getCachedAudioSticker(context.chatJid, context.quoted.id);
  if (cached?.audioMessage) {
    return {
      visualTarget,
      audioTarget: {
        type: "audio",
        mimetype: cached.audioMessage.mimetype ?? undefined,
        message: {
          key: buildQuotedMessageKey(context),
          message: { audioMessage: cached.audioMessage },
        },
      },
    };
  }
  return { visualTarget: null, audioTarget: null };
}

export function resolveMediaTargetWithSoundFallback(
  context: CommandContext,
  allowedTypes: readonly MediaTargetType[],
): MediaTarget | null {
  return (
    resolveMediaTarget(context, allowedTypes) ??
    resolveCachedQuotedStickerTarget(context, allowedTypes)
  );
}

export async function downloadAudioSourceBuffer(
  context: CommandContext,
  target: MediaTarget,
  moduleName: string,
): Promise<Buffer | null> {
  if (target.type === "sticker") {
    const downloaded = await downloadSoundStickerAudio(context, target, moduleName);
    return downloaded.audioBuffer ?? null;
  }
  return fetchValidatedMediaBuffer(context, target, moduleName);
}

export async function relaySoundStickerPayload(
  context: CommandContext,
  payload: { webpBuffer: Buffer; audioBuffer: Buffer; durationSeconds: number },
): Promise<void> {
  await soundStickerSenderService.sendSoundSticker({
    socket: context.socket,
    chatJid: context.chatJid,
    webpBuffer: payload.webpBuffer,
    audioBuffer: payload.audioBuffer,
    fallbackDurationSeconds: payload.durationSeconds,
    quoted: context.message,
  });
}

export async function handleSavePendingSoundClip(context: CommandContext): Promise<void> {
  const sourceTarget = resolveMediaTargetWithSoundFallback(context, ["audio", "video", "sticker"]);
  if (!sourceTarget) {
    await context.reply(
      "Reply pesan Audio, Voice Note, Video bersuara, atau Sound Sticker dengan *.sa sound*.",
    );
    return;
  }

  const audioSource = await downloadAudioSourceBuffer(context, sourceTarget, "sound-sticker-save");
  if (!audioSource) {
    await context.reply(
      "Stiker ini tidak memiliki trek suara. Pilih pesan audio/VN atau video bersuara.",
    );
    return;
  }

  const clip = await stickerService.extractSoundClip(audioSource);
  setPendingUserSoundClip(context.chatJid, context.senderUserJid, clip);
  await context.reply(
    `Audio tersimpan (${String(clip.durationSeconds)} detik, berlaku 5 menit).\nSekarang reply video polos, GIF, foto, atau stiker biasa dengan *.sa* untuk menggabungkannya.`,
  );
}
