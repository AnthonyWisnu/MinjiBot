import {
  generateStyledFonts,
  lightMakerService,
  parseEmojiMixPair,
} from "../../../services/media/lightMaker.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { uiHeader, uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureLightMakerAllowed } from "./lightMakerHelper";

async function handleEmojiMix(context: CommandContext): Promise<void> {
  if (!(await ensureLightMakerAllowed(context))) return;
  try {
    const pair = parseEmojiMixPair(context.argsText);
    if (!pair) {
      await context.reply(
        uiUsage("EMOJI MIX", ".emojimix <emoji1>+<emoji2>", [
          ".emojimix <emoji1>+<emoji2>",
          ".emojimix <emoji1> <emoji2>",
        ]),
      );
      return;
    }

    const webpBuffer = await lightMakerService.createEmojiMixSticker(pair[0], pair[1]);
    await context.socket.sendMessage(
      context.chatJid,
      { sticker: webpBuffer, isAnimated: false },
      { quoted: context.message },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menggabungkan emoji."));
  }
}

async function handleTahta(context: CommandContext): Promise<void> {
  if (!(await ensureLightMakerAllowed(context))) return;
  try {
    const text = context.argsText.trim();
    if (!text) {
      await context.reply(uiUsage("HARTA TAHTA", ".tahta <teks>", [".tahta MINJI"]));
      return;
    }

    const pngBuffer = await lightMakerService.renderTahtaImage(text);
    await context.socket.sendMessage(
      context.chatJid,
      {
        image: pngBuffer,
        mimetype: "image/png",
        caption: `Harta Tahta *${text.toUpperCase().slice(0, 20)}*`,
      },
      { quoted: context.message },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membuat gambar Harta Tahta."));
  }
}

async function handleCarbon(context: CommandContext): Promise<void> {
  if (!(await ensureLightMakerAllowed(context))) return;
  try {
    const argCode = context.argsText.trim();
    const rawCode = argCode.length > 0 ? argCode : (context.quoted?.text?.trim() ?? "");
    if (!rawCode) {
      await context.reply(
        uiUsage(
          "CARBON KODE",
          ".carbon <kode>",
          [".carbon console.log('Halo')"],
          "Bisa juga membalas pesan berisi kode dengan *.carbon*.",
        ),
      );
      return;
    }

    const pngBuffer = await lightMakerService.renderCarbonImage(rawCode);
    await context.socket.sendMessage(
      context.chatJid,
      { image: pngBuffer, mimetype: "image/png" },
      { quoted: context.message },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal merender gambar Carbon."));
  }
}

async function handleStyle(context: CommandContext): Promise<void> {
  try {
    const argText = context.argsText.trim();
    const text = argText.length > 0 ? argText : (context.quoted?.text?.trim() ?? "");
    const variants = generateStyledFonts(text);
    const lines = [
      uiHeader("GAYA FONT"),
      ...variants.map((v, idx) => `${String(idx + 1)}. *${v.label}:*\n${v.text}`),
    ];
    await context.reply(lines.join("\n"));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses gaya teks."));
  }
}

export const textMakerCommands: CommandDefinition[] = [
  { name: "emojimix", aliases: ["emix"], execute: handleEmojiMix },
  { name: "tahta", execute: handleTahta },
  { name: "carbon", execute: handleCarbon },
  { name: "style", aliases: ["font", "fancy"], execute: handleStyle },
];
