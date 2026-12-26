import { logger } from "../../../config/logger";
import { stickerService } from "../../../services/media/sticker.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { resolveMediaTarget } from "../../../utils/mediaTarget";
import { uiUsage } from "../../../utils/mobileUi";
import {
  downloadSoundStickerAudio,
  resolveStickerTargetWithCache,
} from "./soundStickerMedia.helper";
import {
  ensureStickerMediaAllowed,
  fetchValidatedMediaBuffer,
  formatStickerError,
  parseMemeText,
} from "./stickerHelper";

async function executeReverseSticker(
  context: CommandContext,
  mode: "toimg" | "tovideo",
): Promise<void> {
  try {
    if (!(await ensureStickerMediaAllowed(context))) {
      return;
    }

    const target = resolveStickerTargetWithCache(context);
    if (!target) {
      await context.reply(
        mode === "toimg"
          ? "Balas stiker dengan *.gambar* atau *.toimg* untuk mengubahnya ke gambar."
          : "Balas stiker bergerak atau stiker bersuara dengan *.tovideo* untuk mengubahnya ke video.",
      );
      return;
    }

    const modulePrefix = mode === "toimg" ? "sticker-toimg" : "sticker-tovideo";
    const [inputBuffer, soundResult] = await Promise.all([
      fetchValidatedMediaBuffer(context, target, `${modulePrefix}-download`),
      downloadSoundStickerAudio(context, target, modulePrefix),
    ]);

    const output = await stickerService.stickerToMedia(
      inputBuffer,
      Boolean(target.isAnimated),
      soundResult.audioBuffer,
    );

    const expiredAudioCaption =
      soundResult.hadAudioMetadata && !soundResult.audioBuffer
        ? "_(Suara pada stiker ini sudah tidak tersedia atau kedaluwarsa di WhatsApp.)_"
        : undefined;

    if (output.type === "video") {
      await context.socket.sendMessage(
        context.chatJid,
        {
          video: output.buffer,
          mimetype: output.mimetype,
          fileName: output.fileName,
          ...(expiredAudioCaption ? { caption: expiredAudioCaption } : {}),
        },
        { quoted: context.message },
      );
      return;
    }

    if (mode === "tovideo") {
      await context.reply(
        "Stiker ini bukan stiker bergerak/animasi atau sound sticker. Gunakan .toimg untuk stiker biasa.",
      );
      return;
    }

    await context.socket.sendMessage(
      context.chatJid,
      {
        image: output.buffer,
        mimetype: output.mimetype,
        ...(expiredAudioCaption ? { caption: expiredAudioCaption } : {}),
      },
      { quoted: context.message },
    );
  } catch (error: unknown) {
    await context.reply(formatStickerError(error));
  }
}

async function handleStickerToImage(context: CommandContext): Promise<void> {
  await executeReverseSticker(context, "toimg");
}

async function handleStickerToVideo(context: CommandContext): Promise<void> {
  await executeReverseSticker(context, "tovideo");
}

async function handleBratSticker(context: CommandContext): Promise<void> {
  try {
    if (!(await ensureStickerMediaAllowed(context))) {
      return;
    }

    const text = context.argsText.trim();
    if (!text) {
      await context.reply(uiUsage("STIKER BRAT", ".brat <teks>", [".brat kamu nanya"]));
      return;
    }

    const stickerBuffer = await stickerService.createBratSticker(text);

    await context.socket.sendMessage(
      context.chatJid,
      {
        sticker: stickerBuffer,
      },
      { quoted: context.message },
    );
  } catch (error: unknown) {
    logger.error(
      { err: error, commandName: "brat", chatJid: context.chatJid, senderJid: context.senderJid },
      "Gagal memproses command brat",
    );
    await context.reply(formatStickerError(error));
  }
}

async function handleStickerMeme(context: CommandContext): Promise<void> {
  try {
    if (!(await ensureStickerMediaAllowed(context))) {
      return;
    }

    const memeText = context.argsText.trim();
    if (!memeText) {
      await context.reply(
        uiUsage("STIKER MEME", ".smeme <teks atas> | <teks bawah>", [
          ".smeme Lagi santai | Malah diajak lembur",
        ]),
      );
      return;
    }

    const target = resolveMediaTarget(context, ["image", "sticker"]);
    if (!target) {
      await context.reply("Balas gambar atau stiker dengan *.smeme <teks>*.");
      return;
    }

    const inputBuffer = await fetchValidatedMediaBuffer(context, target, "smeme-download");
    const { topText, bottomText } = parseMemeText(memeText);
    const stickerBuffer = await stickerService.createMemeSticker(inputBuffer, topText, bottomText);

    await context.socket.sendMessage(
      context.chatJid,
      {
        sticker: stickerBuffer,
        isAnimated: false,
      },
      { quoted: context.message },
    );
  } catch (error: unknown) {
    logger.error(
      { err: error, commandName: "smeme", chatJid: context.chatJid, senderJid: context.senderJid },
      "Gagal memproses command smeme",
    );
    await context.reply(formatStickerError(error));
  }
}

export const stickerTransformCommands: CommandDefinition[] = [
  { name: "gambar", aliases: ["toimg"], execute: handleStickerToImage },
  { name: "tovideo", aliases: ["tovid", "togif"], execute: handleStickerToVideo },
  { name: "smeme", execute: handleStickerMeme },
  { name: "brat", execute: handleBratSticker },
];
