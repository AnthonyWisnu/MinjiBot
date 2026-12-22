import { formatProvinceListSummary } from "../../../services/info/bmkg/bmkg.constants";
import {
  bmkgBroadcastService,
  type BmkgGroupConfigSummary,
} from "../../../services/info/bmkg/bmkgBroadcast.service";
import { formatBmkgWeatherBroadcast } from "../../../services/info/bmkg/bmkgFeed.helper";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { ensureMediaCommandAllowed } from "../../../utils/dmAccess";
import { formatUserSafeError } from "../../../utils/userSafeError";

function formatBmkgStatus(config: BmkgGroupConfigSummary, prefix?: string): string {
  const provinceText = formatProvinceListSummary(config.provinces, config.isDefaultJava);

  const lines = [
    ...(prefix ? [prefix, ""] : []),
    "*-- [ AUTO BMKG ] --*",
    `Grup     : ${config.tenantName}`,
    `Kode     : ${config.tenantCode}`,
    `Status   : ${config.enabled ? "ON" : "OFF"}`,
    `Gempa    : Semua gempa terbaru BMKG`,
    `Cuaca    : ${provinceText}`,
    "",
    "Perintah:",
    "- .bmkg cuaca [wilayah/pulau] (cek peringatan aktif)",
    "- .bmkg on / .bmkg off (Admin)",
    "- .bmkg provinsi jawa (reset 6 provinsi Jawa)",
    "- .bmkg provinsi jawa, bali, sumatra, ntb, ntt",
    "- .bmkg provinsi semua / off",
    "Preset pulau: jawa, sumatra, bali, nusra, kalimantan, sulawesi, maluku, papua, semua",
  ];

  return lines.join("\n");
}

async function handleBmkgWeatherNow(context: CommandContext, rawFilter: string): Promise<void> {
  if (!(await ensureMediaCommandAllowed(context))) return;

  const result = await bmkgBroadcastService.getLiveWeatherWarnings(context, rawFilter);
  if (result.alerts.length === 0) {
    await context.reply(
      [
        "*[ PERINGATAN CUACA EKSTREM BMKG ]*",
        `Wilayah : ${result.filterLabel}`,
        "",
        "Saat ini tidak ada peringatan dini cuaca ekstrem aktif untuk wilayah tersebut.",
        "",
        "_Tip: Cek nasional dengan .bmkg cuaca semua_",
      ].join("\n"),
    );
    return;
  }

  const first = result.alerts[0];
  if (result.alerts.length === 1 && first) {
    const caption = formatBmkgWeatherBroadcast(
      first,
      result.topCapDetail,
      "_Sumber: BMKG Nowcast (Live)_",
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
      alert.description.length > 150
        ? `${alert.description.slice(0, 147)}...`
        : alert.description || "Waspada cuaca ekstrem.";
    return `${String(idx + 1)}. *${alert.title}*\n   ${shortDesc}`;
  });
  const moreNote =
    result.alerts.length > shown.length
      ? `\n_...dan ${String(result.alerts.length - shown.length)} peringatan provinsi lain. Persempit dengan .bmkg cuaca <provinsi>._`
      : "";

  const text = [
    `*[ CUACA EKSTREM AKTIF BMKG (${String(result.alerts.length)}) ]*`,
    `Filter : ${result.filterLabel}`,
    "",
    ...items,
    ...(moreNote ? [moreNote] : []),
    "",
    "_Tip: Ketik .bmkg cuaca <nama provinsi> untuk lihat detail & peta infografis._",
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

async function handleBmkg(context: CommandContext): Promise<void> {
  try {
    const sub = (context.args[0] ?? "status").toLowerCase();

    if (sub === "cuaca" || sub === "nowcast" || sub === "peringatan" || sub === "alert") {
      await handleBmkgWeatherNow(context, context.args.slice(1).join(" ").trim());
      return;
    }

    if (sub === "status") {
      const config = await bmkgBroadcastService.getGroupBmkgConfig(context);
      await context.reply(formatBmkgStatus(config));
      return;
    }

    if (sub === "on" || sub === "enable" || sub === "enabled") {
      const config = await bmkgBroadcastService.setGroupBmkgEnabled(context, true);
      await context.reply(formatBmkgStatus(config, "Auto-BMKG berhasil diaktifkan."));
      return;
    }

    if (sub === "off" || sub === "disable" || sub === "disabled") {
      const config = await bmkgBroadcastService.setGroupBmkgEnabled(context, false);
      await context.reply(formatBmkgStatus(config, "Auto-BMKG berhasil dinonaktifkan."));
      return;
    }

    if (sub === "provinsi" || sub === "province" || sub === "wilayah") {
      const rawProvinces = context.args.slice(1).join(" ").trim();
      const result = await bmkgBroadcastService.setGroupBmkgProvinces(context, rawProvinces);
      await context.reply(
        formatBmkgStatus(
          result.config,
          `Wilayah peringatan cuaca BMKG diperbarui: ${result.label}`,
        ),
      );
      return;
    }

    await context.reply(
      [
        "Format command salah.",
        "Gunakan:",
        "- .bmkg cuaca [wilayah/pulau]",
        "- .bmkg status",
        "- .bmkg on / .bmkg off",
        "- .bmkg provinsi <preset pulau | nama provinsi | off>",
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Pengaturan Auto-BMKG gagal diproses."));
  }
}

export const bmkgCommands: CommandDefinition[] = [
  { name: "bmkg", aliases: ["autobmkg"], execute: handleBmkg },
];
