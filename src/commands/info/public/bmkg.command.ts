import {
  bmkgBroadcastService,
  type BmkgGroupConfigSummary,
} from "../../../services/info/bmkg/bmkgBroadcast.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatUserSafeError } from "../../../utils/userSafeError";

function formatBmkgStatus(config: BmkgGroupConfigSummary, prefix?: string): string {
  const provinceText =
    config.provinces.length === 0
      ? "Nonaktif (hanya info gempa bumi)"
      : config.isDefaultJava
        ? `${config.provinces.join(", ")} (Default Pulau Jawa)`
        : config.provinces.join(", ");

  const lines = [
    ...(prefix ? [prefix, ""] : []),
    "*-- [ AUTO BMKG ] --*",
    `Grup     : ${config.tenantName}`,
    `Kode     : ${config.tenantCode}`,
    `Status   : ${config.enabled ? "ON" : "OFF"}`,
    `Gempa    : Semua gempa terbaru BMKG`,
    `Cuaca    : ${provinceText}`,
    "",
    "Kontrol admin:",
    "- .bmkg on / .bmkg off",
    "- .bmkg provinsi jawa (reset 6 provinsi Jawa)",
    "- .bmkg provinsi jatim, jateng",
    "- .bmkg provinsi off (gempa saja)",
  ];

  return lines.join("\n");
}

async function handleBmkg(context: CommandContext): Promise<void> {
  try {
    const sub = (context.args[0] ?? "status").toLowerCase();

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
        "- .bmkg status",
        "- .bmkg on / .bmkg off",
        "- .bmkg provinsi <jawa | off | nama provinsi>",
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Pengaturan Auto-BMKG gagal diproses."));
  }
}

export const bmkgCommands: CommandDefinition[] = [
  { name: "bmkg", aliases: ["autobmkg"], execute: handleBmkg },
];
