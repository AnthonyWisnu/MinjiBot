import { formatProvinceListSummary } from "../../../services/info/bmkg/bmkg.constants";
import {
  bmkgBroadcastService,
  type BmkgGroupConfigSummary,
} from "../../../services/info/bmkg/bmkgBroadcast.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { uiBullet, uiField, uiHeader, uiSection, uiUsage } from "../../../utils/mobileUi";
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
    uiHeader("AUTO BMKG"),
    uiField("Grup", `*${config.tenantName}*`),
    uiField("Kode Grup", config.tenantCode),
    uiField("Status", config.enabled ? "*Aktif*" : "*Nonaktif*"),
    uiField("Gempa", "Semua gempa BMKG & peringatan tsunami"),
    uiField("Cuaca", provinceText),
    uiField("Harian", "Kartu cuaca besok otomatis (20:00 WIB)"),
    uiField("PM2.5", "Peringatan saat udara Tidak Sehat+"),
    "",
    uiSection("Cek Manual"),
    uiBullet("*.bmkg cuaca [wilayah/pulau]*"),
    uiBullet("*.cuacabesok <kota>*"),
    uiBullet("*.pm25 [kota]* · *.bmkg udara [kota]*"),
    uiBullet("*.satelit [awan|hujan]* · *.hotspot*"),
    "",
    uiSection("Kontrol Admin"),
    uiBullet("*.bmkg on* · *.bmkg off*"),
    uiBullet("*.bmkg provinsi jawa* (reset 6 provinsi)"),
    uiBullet("*.bmkg provinsi jawa, bali, sumatra*"),
    uiBullet("*.bmkg provinsi semua* · *.bmkg provinsi off*"),
    "",
    "Portal Resmi: https://www.bmkg.go.id/",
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
      uiUsage("AUTO BMKG", ".bmkg <subperintah>", [
        ".bmkg status",
        ".bmkg cuaca jawa",
        ".bmkg besok Surabaya",
        ".bmkg provinsi jawa, bali",
      ]),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Pengaturan Auto-BMKG gagal diproses."));
  }
}

export const bmkgCommands: CommandDefinition[] = [
  { name: "bmkg", aliases: ["autobmkg"], execute: handleBmkg },
];
