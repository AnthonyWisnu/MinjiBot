import { logger } from "../../../config/logger";
import { SOUND_STICKER_MAX_SECONDS } from "../../../services/media/sticker/animatedStickerFfmpeg.helper";
import {
  clearPendingUserSoundClip,
  peekPendingUserSoundClip,
} from "../../../services/media/sticker/soundStickerStore";
import { stickerService } from "../../../services/media/sticker.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import {
  downloadAudioSourceBuffer,
  handleSavePendingSoundClip,
  relaySoundStickerPayload,
  resolveMediaTargetWithSoundFallback,
  resolveVisualAndQuotedAudioTargets,
} from "./soundStickerMedia.helper";
import {
  acquireAllowedStickerTarget,
  ensureStickerMediaAllowed,
  fetchValidatedMediaBuffer,
  formatStickerError,
  toStickerSourceType,
} from "./stickerHelper";

const SA_USAGE_GUIDE = [
  `Cara membuat stiker bersuara (.sa, maks ${String(SOUND_STICKER_MAX_SECONDS)} detik):`,
  "1. Kirim/reply video pendek bersuara dengan *.sa*",
  "2. Campur langsung: reply audio/VN lalu kirim video polos/GIF/foto dengan caption *.sa*",
  "3. Campur 2 langkah: reply audio/VN pakai *.sa sound*, lalu reply video polos/foto/stiker dengan *.sa*",
].join("\n");

export async function handleSticker(context: CommandContext): Promise<void> {
  try {
    const target = await acquireAllowedStickerTarget(
      context,
      "Kirim atau balas gambar, GIF/video pendek, atau stiker dengan *.s*. Untuk stiker bersuara, gunakan *.sa*.",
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
    if (!(await ensureStickerMediaAllowed(context))) {
      return;
    }

    const sub = (context.args[0] ?? "").trim().toLowerCase();
    if (["sound", "audio", "suara", "musik"].includes(sub)) {
      await handleSavePendingSoundClip(context);
      return;
    }
    if (["reset", "batal", "clear", "hapus"].includes(sub)) {
      clearPendingUserSoundClip(context.chatJid, context.senderUserJid);
      await context.reply("Antrean audio sementara untuk .sa telah dihapus.");
      return;
    }

    // 1. Mode campur langsung: pesan utama bawa video/foto/stiker + reply menunjuk ke audio/VN/video
    const directPair = resolveVisualAndQuotedAudioTargets(context);
    if (directPair.visualTarget && directPair.audioTarget) {
      const [visualBuffer, audioSourceBuffer] = await Promise.all([
        fetchValidatedMediaBuffer(context, directPair.visualTarget, "sound-sticker-mix-visual"),
        downloadAudioSourceBuffer(context, directPair.audioTarget, "sound-sticker-mix-audio"),
      ]);
      if (!audioSourceBuffer) {
        await context.reply("Pesan yang di-reply tidak memiliki trek audio yang bisa diambil.");
        return;
      }
      const mixed = await stickerService.createCustomSoundSticker({
        visualBuffer,
        visualType: toStickerSourceType(directPair.visualTarget),
        audioSourceBuffer,
      });
      await relaySoundStickerPayload(context, mixed);
      return;
    }

    const target = resolveMediaTargetWithSoundFallback(context, [
      "video",
      "image",
      "sticker",
      "audio",
    ]);
    if (!target) {
      await context.reply(SA_USAGE_GUIDE);
      return;
    }

    // 2. Mode 2 langkah: gunakan klip yang sebelumnya disimpan via `.sa sound`
    const pendingClip = peekPendingUserSoundClip(context.chatJid, context.senderUserJid);
    if (pendingClip && target.type !== "audio") {
      const visualBuffer = await fetchValidatedMediaBuffer(
        context,
        target,
        "sound-sticker-pending-visual",
      );
      const mixed = await stickerService.createCustomSoundSticker({
        visualBuffer,
        visualType: toStickerSourceType(target),
        preEncodedAudio: pendingClip,
      });
      clearPendingUserSoundClip(context.chatJid, context.senderUserJid);
      await relaySoundStickerPayload(context, mixed);
      return;
    }

    if (target.type === "audio") {
      await context.reply(
        "Untuk memakai audio/VN ini ke stiker:\n1. Reply audio ini sambil kirim video/GIF/foto + caption *.sa*\n2. Atau reply audio ini dengan *.sa sound*, lalu reply video/foto/stiker dengan *.sa*",
      );
      return;
    }

    if (target.type !== "video") {
      await context.reply(
        `Media ini tidak punya audio tersimpan.\n${SA_USAGE_GUIDE}\n(Untuk stiker biasa tanpa suara, gunakan *.s*.)`,
      );
      return;
    }

    // 3. Mode klasik 1 video bersuara (hingga 15 detik)
    const inputBuffer = await fetchValidatedMediaBuffer(context, target, "sound-sticker-download");
    const videoSticker = await stickerService.createVideoStickerWithSound(inputBuffer);
    if (!videoSticker.hasAudio) {
      await context.reply(
        "Video/GIF ini tidak memiliki trek suara.\nUntuk mengisi suara: reply audio/VN dengan video ini + caption *.sa*, atau pakai *.sa sound* dulu lalu reply video ini dengan *.sa*. (Untuk stiker tanpa suara, gunakan *.s*.)",
      );
      return;
    }

    await relaySoundStickerPayload(context, videoSticker);
  } catch (error: unknown) {
    logger.error(
      { err: error, commandName: "sa", chatJid: context.chatJid, senderJid: context.senderJid },
      "Gagal memproses command sound sticker (.sa)",
    );
    await context.reply(formatStickerError(error));
  }
}

export const stickerCoreCommands: CommandDefinition[] = [
  { name: "s", aliases: ["sticker"], execute: handleSticker },
  { name: "sa", aliases: ["stickeraudio", "stickersound"], execute: handleSoundSticker },
];
