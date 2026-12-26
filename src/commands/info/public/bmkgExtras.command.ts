import { bmkgBroadcastService } from "../../../services/info/bmkg/bmkgBroadcast.service";
import {
  formatPm25Report,
  type BmkgSatelliteMode,
} from "../../../services/info/bmkg/bmkgExtras.helper";
import { formatBmkgWeatherBroadcast } from "../../../services/info/bmkg/bmkgFeed.helper";
import { formatDailyForecastDetail } from "../../../services/info/bmkg/bmkgForecast.helper";
import { bmkgWeatherCardService } from "../../../services/info/bmkg/bmkgWeatherCard.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { ensureMediaCommandAllowed } from "../../../utils/dmAccess";
import { uiBoldField, uiHeader, uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";

export async function replyBmkgWeatherNow(
  context: CommandContext,
  rawFilter: string,
): Promise<void> {
  if (!(await ensureMediaCommandAllowed(context))) return;

  const result = await bmkgBroadcastService.getLiveWeatherWarnings(context, rawFilter);
  if (result.alerts.length === 0) {
    await context.reply(
      [
        uiHeader("PERINGATAN CUACA EKSTREM"),
        uiBoldField("Wilayah", result.filterLabel),
        "",
        "Saat ini tidak ada peringatan dini cuaca ekstrem aktif untuk wilayah tersebut.",
        "",
        "Peta Peringatan: https://nowcasting.bmkg.go.id/",
        "_Cek nasional: *.bmkg cuaca semua* · Sumber: BMKG Indonesia_",
      ].join("\n"),
    );
    return;
  }

  const first = result.alerts[0];
  if (result.alerts.length === 1 && first) {
    const caption = formatBmkgWeatherBroadcast(
      first,
      result.topCapDetail,
      "_Sumber: BMKG Indonesia_",
    );
    if (result.topCapDetail?.infographicBuffer) {
      await context.socket.sendMessage(
        context.chatJid,
        { image: result.topCapDetail.infographicBuffer, mimetype: "image/jpeg", caption },
        { quoted: context.message },
      );
      return;
    }
    await context.reply(caption);
    return;
  }

  const shown = result.alerts.slice(0, 8);
  const items = shown.map((alert, idx) => {
    const shortDesc =
      alert.description.length > 140
        ? `${alert.description.slice(0, 137)}...`
        : alert.description || "Waspada cuaca ekstrem.";
    return `${String(idx + 1)}. *${alert.title}*\n${shortDesc}`;
  });
  const moreNote =
    result.alerts.length > shown.length
      ? `_...dan ${String(result.alerts.length - shown.length)} peringatan provinsi lain. Persempit dengan .bmkg cuaca <provinsi>._`
      : "";

  const text = [
    uiHeader(`CUACA EKSTREM AKTIF (${String(result.alerts.length)})`),
    uiBoldField("Wilayah", result.filterLabel),
    "",
    items.join("\n\n"),
    ...(moreNote ? ["", moreNote] : []),
    "",
    "Peta Peringatan: https://nowcasting.bmkg.go.id/",
    "_Ketik *.bmkg cuaca <provinsi>* untuk peta infografis · Sumber: BMKG Indonesia_",
  ].join("\n");

  if (result.topCapDetail?.infographicBuffer) {
    await context.socket.sendMessage(
      context.chatJid,
      { image: result.topCapDetail.infographicBuffer, mimetype: "image/jpeg", caption: text },
      { quoted: context.message },
    );
    return;
  }
  await context.reply(text);
}

export async function replyTomorrowForecast(
  context: CommandContext,
  rawCity: string,
): Promise<void> {
  if (!(await ensureMediaCommandAllowed(context))) return;
  const city = rawCity.trim();
  if (!city) {
    await context.reply(
      uiUsage("PRAKIRAAN CUACA BESOK", ".cuacabesok <kota>", [
        ".cuacabesok Surabaya",
        ".cuaca Jakarta besok",
      ]),
    );
    return;
  }
  const summary = await bmkgBroadcastService.getTomorrowForecast(city);
  const caption = formatDailyForecastDetail(summary);
  const card = await bmkgWeatherCardService.renderSingleCityWeatherCard(summary).catch(() => null);
  if (card) {
    await context.socket.sendMessage(
      context.chatJid,
      { image: card, mimetype: "image/png", caption },
      { quoted: context.message },
    );
    return;
  }
  await context.reply(caption);
}

export async function replyPm25Report(
  context: CommandContext,
  filterQuery?: string,
): Promise<void> {
  if (!(await ensureMediaCommandAllowed(context))) return;
  const stations = await bmkgBroadcastService.getPm25Stations();
  await context.reply(formatPm25Report(stations, filterQuery));
}

export async function replySatelliteImage(
  context: CommandContext,
  mode: BmkgSatelliteMode,
): Promise<void> {
  if (!(await ensureMediaCommandAllowed(context))) return;
  const result = await bmkgBroadcastService.getSatelliteMap(mode);
  await context.socket.sendMessage(
    context.chatJid,
    { image: result.buffer, mimetype: "image/png", caption: result.caption },
    { quoted: context.message },
  );
}

async function handleCuacaBesok(context: CommandContext): Promise<void> {
  try {
    await replyTomorrowForecast(context, context.argsText);
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengambil prakiraan cuaca besok."));
  }
}

async function handlePm25(context: CommandContext): Promise<void> {
  try {
    await replyPm25Report(context, context.argsText);
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengambil data kualitas udara PM2.5."));
  }
}

async function handleSatelit(context: CommandContext): Promise<void> {
  try {
    const raw = (context.args[0] ?? "awan").trim().toLowerCase();
    const mode: BmkgSatelliteMode = raw === "hujan" || raw === "rain" ? "hujan" : "awan";
    await replySatelliteImage(context, mode);
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengambil citra satelit BMKG."));
  }
}

async function handleHotspot(context: CommandContext): Promise<void> {
  try {
    await replySatelliteImage(context, "hotspot");
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengambil peta titik panas BMKG."));
  }
}

export const bmkgExtrasCommands: CommandDefinition[] = [
  { name: "cuacabesok", aliases: ["besokcuaca", "prakiraancuaca"], execute: handleCuacaBesok },
  { name: "pm25", aliases: ["polusi", "kualitasudara"], execute: handlePm25 },
  { name: "satelit", execute: handleSatelit },
  { name: "hotspot", aliases: ["karhutla"], execute: handleHotspot },
];
