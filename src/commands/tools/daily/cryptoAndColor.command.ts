import { dailyUtilityService } from "../../../services/tools/dailyUtility.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { ensureMediaCommandAllowed } from "../../../utils/dmAccess";
import { uiBoldField, uiField, uiHeader, uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";

async function handleHash(context: CommandContext): Promise<void> {
  if (!(await ensureMediaCommandAllowed(context))) return;
  const algo = context.args[0];
  const rest = context.args.slice(1).join(" ").trim() || (context.quoted?.text ?? "").trim();
  if (!algo || !rest) {
    await context.reply(
      uiUsage("HASH TEKS", ".hash <md5|sha1|sha256|sha512> <teks>", [".hash sha256 minjibot"]),
    );
    return;
  }
  try {
    const res = dailyUtilityService.hashText(algo, rest);
    await context.reply([uiHeader(`HASH ${res.algo}`), res.digest].join("\n"));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membuat hash."));
  }
}

async function handlePassGen(context: CommandContext): Promise<void> {
  if (!(await ensureMediaCommandAllowed(context))) return;
  const len = context.args[0] ? Number.parseInt(context.args[0], 10) : 16;
  const password = dailyUtilityService.generatePassword(Number.isInteger(len) ? len : 16);
  await context.reply(
    [
      uiHeader("GENERATOR PASSWORD"),
      uiField("Panjang", `${String(password.length)} karakter`),
      "",
      `\`${password}\``,
    ].join("\n"),
  );
}

async function handleUuid(context: CommandContext): Promise<void> {
  if (!(await ensureMediaCommandAllowed(context))) return;
  await context.reply([uiHeader("UUID V4"), dailyUtilityService.generateUuid()].join("\n"));
}

async function handleColor(context: CommandContext): Promise<void> {
  if (!(await ensureMediaCommandAllowed(context))) return;
  const hex = context.args[0];
  if (!hex) {
    await context.reply(uiUsage("PRATINJAU WARNA", ".color <#hex>", [".color #38BDF8"]));
    return;
  }
  try {
    const res = await dailyUtilityService.renderColorPreview(hex);
    await context.socket.sendMessage(
      context.chatJid,
      {
        image: res.pngBuffer,
        caption: [
          uiHeader("PRATINJAU WARNA"),
          uiBoldField("HEX", res.hex),
          uiField("RGB", `rgb(${String(res.r)}, ${String(res.g)}, ${String(res.b)})`),
          uiField("HSL", `hsl(${String(res.h)}, ${String(res.s)}%, ${String(res.l)}%)`),
        ].join("\n"),
      },
      { quoted: context.message },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membuat pratinjau warna."));
  }
}

export const cryptoAndColorCommands: CommandDefinition[] = [
  { name: "hash", execute: handleHash },
  { name: "passgen", execute: handlePassGen },
  { name: "uuid", execute: handleUuid },
  { name: "color", aliases: ["warna"], execute: handleColor },
];
