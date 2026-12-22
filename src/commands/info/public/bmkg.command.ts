import { formatProvinceListSummary } from "../../../services/info/bmkg/bmkg.constants";
import {
  bmkgBroadcastService,
  type BmkgGroupConfigSummary,
} from "../../../services/info/bmkg/bmkgBroadcast.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  replyBmkgWeatherNow,
  replyPm25Report,
  replySatelliteImage,
  replyTomorrowForecast,
} from "./bmkgExtras.command";

function formatBmkgStatus(config: BmkgGroupConfigSummary, prefix?: string): string {
  const provinceText = formatProvinceListSummary(config.provinces, config.isDefaultJava);

  const lines = [
    ...(prefix ? [prefix, ""] : []),
    "*-- [ AUTO BMKG ] --*",
    `Grup     : ${config.tenantName}`,
    `Kode     : ${config.tenantCode}`,
    `Status   : ${config.enabled ? "ON" : "OFF"}`,
    `Gempa    : Semua gempa terbaru BMKG + Tsunami InaTEWS`,
    `Cuaca    : ${provinceText}`,
    `Harian   : Ringkasan cuaca besok otomatis (20:00 WIB)`,
    `PM2.5    : Peringatan saat naik ke Tidak Sehat+`,
    "",
    "Cek manual:",
    "- .bmkg cuaca [wilayah/pulau]",
    "- .bmkg besok <kota> (atau .cuacabesok <kota>)",
    "- .bmkg udara [kota] (atau .pm25 [kota])",
    "- .bmkg satelit [awan|hujan] (atau .satelit)",
    "- .bmkg hotspot (atau .karhutla)",
    "",
    "Kontrol admin (Owner / Admin Grup WA):",
    "- .bmkg on / .bmkg off",
    "- .bmkg provinsi jawa (reset 6 provinsi Jawa)",
    "- .bmkg provinsi jawa, bali, sumatra, ntb, ntt",
    "- .bmkg provinsi semua / off",
  ];

  return lines.join("\n");
}

async function handleBmkg(context: CommandContext): Promise<void> {
  try {
    const sub = (context.args[0] ?? "status").toLowerCase();
    const rest = context.args.slice(1).join(" ").trim();

    if (sub === "cuaca" || sub === "nowcast" || sub === "peringatan" || sub === "alert") {
      await replyBmkgWeatherNow(context, rest);
      return;
    }
    if (sub === "besok" || sub === "prakiraan") {
      await replyTomorrowForecast(context, rest);
      return;
    }
    if (sub === "udara" || sub === "pm25" || sub === "polusi") {
      await replyPm25Report(context, rest);
      return;
    }
    if (sub === "satelit" || sub === "awan") {
      await replySatelliteImage(context, rest.toLowerCase() === "hujan" ? "hujan" : "awan");
      return;
    }
    if (sub === "hujan") {
      await replySatelliteImage(context, "hujan");
      return;
    }
    if (sub === "hotspot" || sub === "karhutla") {
      await replySatelliteImage(context, "hotspot");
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
      const result = await bmkgBroadcastService.setGroupBmkgProvinces(context, rest);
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
        "- .bmkg status | on | off | provinsi <wilayah>",
        "- .bmkg cuaca [wilayah/pulau] | besok <kota>",
        "- .bmkg udara [kota] | satelit [awan|hujan] | hotspot",
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Pengaturan Auto-BMKG gagal diproses."));
  }
}

export const bmkgCommands: CommandDefinition[] = [
  { name: "bmkg", aliases: ["autobmkg"], execute: handleBmkg },
];
