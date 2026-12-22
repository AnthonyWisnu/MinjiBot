import { bmkgBroadcastService } from "../../../services/info/bmkg/bmkgBroadcast.service";
import { formatRealtimeGempaList } from "../../../services/info/bmkg/bmkgExtras.helper";
import {
  buildGoogleMapsUrl,
  classifyGempaUrgency,
  formatBmkgGempaMessage,
} from "../../../services/info/bmkg/bmkgFeed.helper";
import { publicInfoService, type GempaInfo } from "../../../services/info/publicInfo.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { ensureMediaCommandAllowed } from "../../../utils/dmAccess";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { replyTomorrowForecast } from "./bmkgExtras.command";

function formatGempaList(mode: "m5" | "dirasakan", list: GempaInfo[]): string {
  const title =
    mode === "m5" ? "*[ 5 GEMPA TERKINI M >= 5.0 BMKG ]*" : "*[ 5 GEMPA DIRASAKAN TERBARU BMKG ]*";

  const rows = list.slice(0, 5).map((g, idx) => {
    const mapsUrl = buildGoogleMapsUrl(g.koordinat);
    const urgency = classifyGempaUrgency(g);
    const badge = urgency.tsunamiRisk
      ? " [POTENSI TSUNAMI]"
      : urgency.highMagnitude
        ? " [M>=6.0]"
        : "";
    const detailLine =
      mode === "dirasakan" ? `   Dirasakan: ${g.dirasakan}` : `   Potensi  : ${g.potensi}`;
    return [
      `${String(idx + 1)}. *M ${g.magnitude} SR*${badge} - ${g.wilayah}`,
      `   Waktu    : ${g.tanggal}, ${g.jam} | Kedalaman: ${g.kedalaman}`,
      detailLine,
      ...(mapsUrl ? [`   Peta     : ${mapsUrl}`] : []),
    ].join("\n");
  });

  return [title, "", ...rows, "", "_Sumber: BMKG Indonesia_"].join("\n");
}

async function handleInfoGempa(context: CommandContext): Promise<void> {
  try {
    if (!(await ensureMediaCommandAllowed(context))) return;
    const sub = (context.args[0] ?? "").trim().toLowerCase();

    if (sub === "m5" || sub === "terkini" || sub === "5+") {
      const list = await publicInfoService.getInfoGempaList("m5");
      await context.reply(formatGempaList("m5", list));
      return;
    }

    if (sub === "dirasakan" || sub === "felt" || sub === "mmi") {
      const list = await publicInfoService.getInfoGempaList("dirasakan");
      await context.reply(formatGempaList("dirasakan", list));
      return;
    }

    if (sub === "realtime" || sub === "live" || sub === "kecil") {
      const items = await bmkgBroadcastService.getRealtimeGempa();
      await context.reply(formatRealtimeGempaList(items));
      return;
    }

    const info = await publicInfoService.getInfoGempa();
    const caption = formatBmkgGempaMessage(
      info,
      "_Sumber: BMKG Indonesia | Cek list: .gempa m5 / .gempa dirasakan / .gempa realtime_",
    );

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
    const raw = context.argsText.trim();
    if (!raw) {
      await context.reply(
        "Format salah.\nGunakan: *.infocuaca <kota>* atau *.cuaca <kota> besok*\nContoh: *.cuaca Surabaya besok*",
      );
      return;
    }

    if (/\bbesok$/i.test(raw)) {
      const cityForTomorrow = raw.replace(/\s*besok$/i, "").trim();
      await replyTomorrowForecast(context, cityForTomorrow);
      return;
    }

    const c = await publicInfoService.getInfoCuaca(raw);
    const tomorrow = await bmkgBroadcastService.getTomorrowForecast(raw).catch(() => null);
    await context.reply(
      [
        "*-- [ INFO CUACA ] --*",
        `Lokasi     : *${c.cityName}* (${c.country})`,
        `Kondisi    : ${c.condition}`,
        `Suhu       : *${c.temperatureC.toFixed(1)} °C* (Terasa ${c.feelsLikeC.toFixed(1)} °C)`,
        `Kelembapan : ${String(Math.round(c.humidityPct))}%`,
        `Angin      : ${c.windKmh.toFixed(1)} km/jam`,
        `Zona Waktu : ${c.timezone}`,
        ...(tomorrow
          ? [
              "",
              `Besok (${tomorrow.source}): *${tomorrow.dominantCondition}*, ${String(tomorrow.minTempC)}-${String(tomorrow.maxTempC)}°C`,
              `_Detail per jam: .cuacabesok ${raw}_`,
            ]
          : []),
        "",
        "_Sumber: Open-Meteo & BMKG_",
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
      await context.reply(
        "Format salah.\nGunakan: *.wikipedia <topik>*\nContoh: *.wikipedia Indonesia*",
      );
      return;
    }

    const wiki = await publicInfoService.getWikipediaSummary(query);
    await context.reply(
      [
        `*-- [ WIKIPEDIA (${wiki.lang.toUpperCase()}) ] --*`,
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
