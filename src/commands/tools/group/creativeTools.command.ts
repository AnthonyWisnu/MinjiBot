import {
  createTtpSticker,
  evaluateSafeMathExpression,
  generateQrCodePng,
} from "../../../services/media/localTools.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { isMediaCommandAllowed } from "../../../utils/dmAccess";
import { formatUserSafeError } from "../../../utils/userSafeError";

async function handleQrCode(context: CommandContext): Promise<void> {
  if (!(await isMediaCommandAllowed(context))) {
    await context.reply("Fitur ini hanya tersedia di grup tenant aktif atau private chat pengguna tenant aktif.");
    return;
  }

  const text = context.argsText.trim();
  if (!text) {
    await context.reply("Format salah.\nGunakan: .qr <teks atau link>\nContoh: .qr https://example.com");
    return;
  }

  try {
    const png = await generateQrCodePng(text);
    await context.socket.sendMessage(
      context.chatJid,
      {
        image: png,
        caption: `QR Code untuk:\n${text.slice(0, 120)}`,
      },
      { quoted: context.message },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membuat QR Code."));
  }
}

async function handleCalculator(context: CommandContext): Promise<void> {
  const expr = context.argsText.trim();
  if (!expr) {
    await context.reply("Gunakan: .calc <ekspresi>\nContoh: .calc (25 + 15) * 3 / 2");
    return;
  }

  try {
    const result = evaluateSafeMathExpression(expr);
    await context.reply(
      [
        "*─── [ KALKULATOR ] ───*",
        "",
        `• Soal  : ${expr}`,
        `• Hasil : *${result.toLocaleString("id-ID", { maximumFractionDigits: 8 })}*`,
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menghitung ekspresi matematika."));
  }
}

async function handleTtpSticker(context: CommandContext): Promise<void> {
  if (!(await isMediaCommandAllowed(context))) {
    await context.reply("Fitur ini hanya tersedia di grup tenant aktif atau private chat pengguna tenant aktif.");
    return;
  }

  const text = context.argsText.trim();
  if (!text) {
    await context.reply("Format salah.\nGunakan: .ttp <teks>\nContoh: .ttp Gas Mabar!");
    return;
  }

  try {
    const stickerBuffer = await createTtpSticker(text);
    await context.socket.sendMessage(
      context.chatJid,
      { sticker: stickerBuffer },
      { quoted: context.message },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membuat stiker .ttp."));
  }
}

export const creativeToolsCommands: CommandDefinition[] = [
  { name: "qr", aliases: ["qrcode"], execute: handleQrCode },
  { name: "calc", aliases: ["kalkulator"], execute: handleCalculator },
  { name: "ttp", execute: handleTtpSticker },
];
