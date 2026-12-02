import { publicInfoService } from "../../../services/info/publicInfo.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { ensureMediaCommandAllowed } from "../../../utils/dmAccess";
import { formatUserSafeError } from "../../../utils/userSafeError";

async function handleInfoGempa(context: CommandContext): Promise<void> {
  try {
    if (!(await ensureMediaCommandAllowed(context))) return;
    const info = await publicInfoService.getInfoGempa();
    const caption = [
      "*── [ INFO GEMPA BMKG ] ──*",
      `Tanggal   : ${info.tanggal}`,
      `Waktu     : ${info.jam}`,
      `Magnitudo : *${info.magnitude} SR*`,
      `Kedalaman : ${info.kedalaman}`,
      `Koordinat : ${info.koordinat}`,
      `Wilayah   : ${info.wilayah}`,
      `Potensi   : ${info.potensi}`,
      `Dirasakan : ${info.dirasakan}`,
      "",
      "_Sumber: BMKG Indonesia_",
    ].join("\n");

    if (info.shakemapBuffer) {
      await context.socket.sendMessage(
        context.chatJid,
        { image: info.shakemapBuffer, mimetype: "image/jpeg", caption },
        { quoted: context.message },
      );
      return;
    }
    await context.reply(caption);
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengambil info gempa terkini."));
  }
}

async function handleInfoCuaca(context: CommandContext): Promise<void> {
  try {
    if (!(await ensureMediaCommandAllowed(context))) return;
    const city = context.argsText.trim();
    if (!city) {
      await context.reply("Format salah.\nGunakan: *.infocuaca <kota>*\nContoh: *.infocuaca Jakarta*");
      return;
    }

    const c = await publicInfoService.getInfoCuaca(city);
    await context.reply(
      [
        "*── [ INFO CUACA ] ──*",
        `Lokasi     : *${c.cityName}* (${c.country})`,
        `Kondisi    : ${c.condition}`,
        `Suhu       : *${c.temperatureC.toFixed(1)} °C* (Terasa ${c.feelsLikeC.toFixed(1)} °C)`,
        `Kelembapan : ${String(Math.round(c.humidityPct))}%`,
        `Angin      : ${c.windKmh.toFixed(1)} km/jam`,
        `Zona Waktu : ${c.timezone}`,
        "",
        "_Sumber: Open-Meteo_",
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengambil info cuaca."));
  }
}

async function handleWikipedia(context: CommandContext): Promise<void> {
  try {
    if (!(await ensureMediaCommandAllowed(context))) return;
    const query = context.argsText.trim();
    if (!query) {
      await context.reply("Format salah.\nGunakan: *.wikipedia <topik>*\nContoh: *.wikipedia Indonesia*");
      return;
    }

    const wiki = await publicInfoService.getWikipediaSummary(query);
    await context.reply(
      [
        `*── [ WIKIPEDIA (${wiki.lang.toUpperCase()}) ] ──*`,
        `*${wiki.title}*`,
        "",
        wiki.extract,
        "",
        `Selengkapnya: ${wiki.pageUrl}`,
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mencari artikel Wikipedia."));
  }
}

export const weatherWikiCommands: CommandDefinition[] = [
  { name: "infogempa", aliases: ["gempa"], execute: handleInfoGempa },
  { name: "infocuaca", aliases: ["cuaca"], execute: handleInfoCuaca },
  { name: "wikipedia", aliases: ["wiki"], execute: handleWikipedia },
];
