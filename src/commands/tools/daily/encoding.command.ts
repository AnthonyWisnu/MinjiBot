import { dailyUtilityService } from "../../../services/tools/dailyUtility.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { uiHeader, uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { resolveTextOrQuoted } from "./dailyContext";

async function handleMorse(context: CommandContext): Promise<void> {
  const text = resolveTextOrQuoted(context);
  if (!text) {
    await context.reply(uiUsage("SANDI MORSE", ".morse <teks>", [".morse HALO MINJI"]));
    return;
  }
  await context.reply([uiHeader("SANDI MORSE"), dailyUtilityService.encodeMorse(text)].join("\n"));
}

async function handleUnmorse(context: CommandContext): Promise<void> {
  const text = resolveTextOrQuoted(context);
  if (!text) {
    await context.reply(uiUsage("DECODE MORSE", ".unmorse <kode_morse>", [".unmorse .... .- .-.. ---"]));
    return;
  }
  await context.reply([uiHeader("HASIL DECODE MORSE"), dailyUtilityService.decodeMorse(text)].join("\n"));
}

async function handleBiner(context: CommandContext): Promise<void> {
  const text = resolveTextOrQuoted(context);
  if (!text || text.length > 200) {
    await context.reply(
      uiUsage("KONVERSI BINER", ".biner <teks>", [".biner Halo"], "Maksimal 200 karakter."),
    );
    return;
  }
  await context.reply([uiHeader("HASIL BINER"), dailyUtilityService.encodeBinary(text)].join("\n"));
}

async function handleUnbiner(context: CommandContext): Promise<void> {
  const text = resolveTextOrQuoted(context);
  if (!text) {
    await context.reply(uiUsage("DECODE BINER", ".unbiner <deretan_8bit>", [".unbiner 01001000 01101001"]));
    return;
  }
  try {
    await context.reply([uiHeader("HASIL DECODE BINER"), dailyUtilityService.decodeBinary(text)].join("\n"));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menerjemahkan kode biner."));
  }
}

async function handleBase64Enc(context: CommandContext): Promise<void> {
  const text = resolveTextOrQuoted(context);
  if (!text) {
    await context.reply(uiUsage("ENCODE BASE64", ".base64enc <teks>", [".base64enc Halo Minji"]));
    return;
  }
  await context.reply([uiHeader("ENCODE BASE64"), Buffer.from(text, "utf8").toString("base64")].join("\n"));
}

async function handleBase64Dec(context: CommandContext): Promise<void> {
  const text = resolveTextOrQuoted(context);
  if (!text) {
    await context.reply(uiUsage("DECODE BASE64", ".base64dec <teks_base64>", [".base64dec SGFsbw=="]));
    return;
  }
  const decoded = Buffer.from(text.trim(), "base64").toString("utf8");
  await context.reply([uiHeader("DECODE BASE64"), decoded].join("\n"));
}

export const encodingCommands: CommandDefinition[] = [
  { name: "morse", execute: handleMorse },
  { name: "unmorse", execute: handleUnmorse },
  { name: "biner", execute: handleBiner },
  { name: "unbiner", execute: handleUnbiner },
  { name: "base64enc", execute: handleBase64Enc },
  { name: "base64dec", execute: handleBase64Dec },
];
