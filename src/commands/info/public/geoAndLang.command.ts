import { publicInfoService } from "../../../services/info/publicInfo.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { ensureMediaCommandAllowed } from "../../../utils/dmAccess";
import { uiBoldField, uiField, uiHeader, uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";

async function handleTranslate(context: CommandContext): Promise<void> {
  try {
    if (!(await ensureMediaCommandAllowed(context))) return;
    const lang = context.args[0]?.trim() ?? "";
    const argBody = context.args.slice(1).join(" ").trim();
    const body = argBody.length > 0 ? argBody : (context.quoted?.text?.trim() ?? "");
    if (!lang || !body) {
      await context.reply(
        uiUsage("TERJEMAHAN", ".translate <kode_bahasa> <teks>", [
          ".translate en Selamat pagi semua",
          ".tr id Good morning",
        ]),
      );
      return;
    }

    const translated = await publicInfoService.translateText(lang, body);
    await context.reply([uiHeader(`TERJEMAHAN (${lang.toUpperCase()})`), translated].join("\n"));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menerjemahkan teks."));
  }
}

async function handleKbbi(context: CommandContext): Promise<void> {
  try {
    if (!(await ensureMediaCommandAllowed(context))) return;
    const word = context.argsText.trim();
    if (!word) {
      await context.reply(uiUsage("KAMUS KBBI", ".kbbi <kata>", [".kbbi merdeka"]));
      return;
    }

    const def = await publicInfoService.getKbbiDefinition(word);
    await context.reply([uiHeader(`KAMUS: ${word.toUpperCase()}`), def].join("\n"));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mencari arti kata."));
  }
}

async function handleJarak(context: CommandContext): Promise<void> {
  try {
    if (!(await ensureMediaCommandAllowed(context))) return;
    const raw = context.argsText.trim();
    const sep = raw.includes("|") ? "|" : raw.includes("-") ? "-" : "";
    const parts = sep
      ? raw
          .split(sep)
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
    if (parts.length < 2 || !parts[0] || !parts[1]) {
      await context.reply(
        uiUsage("JARAK ANTAR KOTA", ".jarak <kota1> | <kota2>", [".jarak Jakarta | Bali"]),
      );
      return;
    }

    const info = await publicInfoService.calculateCityDistance(parts[0], parts[1]);
    await context.reply(
      [
        uiHeader("JARAK ANTAR KOTA"),
        uiField("Dari", info.fromName),
        uiField("Tujuan", info.toName),
        uiBoldField("Jarak", `${info.distanceKm.toFixed(1)} km (${info.distanceMiles.toFixed(1)} mil)`),
        uiField("Est. Mobil", `~${info.estCarHours.toFixed(1)} jam`),
        uiField("Est. Pesawat", `~${info.estFlightHours.toFixed(1)} jam`),
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menghitung jarak antar kota."));
  }
}

export const geoAndLangCommands: CommandDefinition[] = [
  { name: "translate", aliases: ["tr"], execute: handleTranslate },
  { name: "kbbi", execute: handleKbbi },
  { name: "jarak", execute: handleJarak },
];
