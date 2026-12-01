import { dailyUtilityService } from "../../../services/tools/dailyUtility.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { resolveTextOrQuoted } from "./dailyContext";

async function handleMorse(context: CommandContext): Promise<void> {
  const text = resolveTextOrQuoted(context);
  if (!text) {
    await context.reply("Format: .morse <teks>\nContoh: .morse HALO MINJI");
    return;
  }
  await context.reply(`*Morse:*\n${dailyUtilityService.encodeMorse(text)}`);
}

async function handleUnmorse(context: CommandContext): Promise<void> {
  const text = resolveTextOrQuoted(context);
  if (!text) {
    await context.reply("Format: .unmorse <kode_morse>\nContoh: .unmorse .... .- .-.. ---");
    return;
  }
  await context.reply(`*Teks:*\n${dailyUtilityService.decodeMorse(text)}`);
}

async function handleBiner(context: CommandContext): Promise<void> {
  const text = resolveTextOrQuoted(context);
  if (!text || text.length > 200) {
    await context.reply("Format: .biner <teks> (maks 200 karakter)");
    return;
  }
  await context.reply(`*Biner:*\n${dailyUtilityService.encodeBinary(text)}`);
}

async function handleUnbiner(context: CommandContext): Promise<void> {
  const text = resolveTextOrQuoted(context);
  if (!text) {
    await context.reply("Format: .unbiner <deretan_8bit>\nContoh: .unbiner 01001000 01101001");
    return;
  }
  try {
    await context.reply(`*Teks:*\n${dailyUtilityService.decodeBinary(text)}`);
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal decode biner."));
  }
}

async function handleBase64Enc(context: CommandContext): Promise<void> {
  const text = resolveTextOrQuoted(context);
  if (!text) {
    await context.reply("Format: .base64enc <teks>");
    return;
  }
  await context.reply(`*Base64:*\n${Buffer.from(text, "utf8").toString("base64")}`);
}

async function handleBase64Dec(context: CommandContext): Promise<void> {
  const text = resolveTextOrQuoted(context);
  if (!text) {
    await context.reply("Format: .base64dec <base64>");
    return;
  }
  const decoded = Buffer.from(text.trim(), "base64").toString("utf8");
  await context.reply(`*Decoded:*\n${decoded}`);
}

export const encodingCommands: CommandDefinition[] = [
  { name: "morse", execute: handleMorse },
  { name: "unmorse", execute: handleUnmorse },
  { name: "biner", execute: handleBiner },
  { name: "unbiner", execute: handleUnbiner },
  { name: "base64enc", execute: handleBase64Enc },
  { name: "base64dec", execute: handleBase64Dec },
];
