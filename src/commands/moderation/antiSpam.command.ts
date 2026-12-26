import type { TenantFeatureSetting, TenantGroup, TenantGroupSetting } from "@prisma/client";

import { antiSpamService } from "../../services/moderation/antiSpam.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { formatNullableText } from "../../utils/format";
import { uiBoldField, uiField, uiHeader, uiUsage } from "../../utils/mobileUi";
import { formatUserSafeError } from "../../utils/userSafeError";

const ANTI_SPAM_MODE_LABELS: Record<string, string> = {
  NORMAL: "Normal",
  SOFT: "Ringan",
  STRICT: "Ketat",
};

export const antiSpamCommands: CommandDefinition[] = [
  {
    name: "antispam",
    execute: handleAntiSpam,
  },
];

async function handleAntiSpam(context: CommandContext): Promise<void> {
  try {
    const [rawAction, value] = context.args;
    const action = rawAction?.trim().toLowerCase();
    if (!action) {
      await context.reply(
        uiUsage("ANTISPAM", ".antispam <on|off|status|mode>", [
          ".antispam on",
          ".antispam off",
          ".antispam status",
          ".antispam mode normal",
        ]),
      );
      return;
    }

    if (action === "status") {
      const result = await antiSpamService.getAntiSpamConfig(context);
      await context.reply(formatAntiSpamConfig(result, "STATUS ANTISPAM"));
      return;
    }

    if (action === "mode") {
      if (!value) {
        await context.reply(
          uiUsage("MODE ANTISPAM", ".antispam mode <normal|soft|strict>", [
            ".antispam mode normal",
            ".antispam mode soft",
            ".antispam mode strict",
          ]),
        );
        return;
      }

      const mode = antiSpamService.parseAntiSpamMode(value);
      const result = await antiSpamService.setAntiSpamMode(context, mode);
      await context.reply(formatAntiSpamConfig(result));
      return;
    }

    const enabled = antiSpamService.parseAntiSpamToggle(action);
    const result = await antiSpamService.setAntiSpamEnabled(context, enabled);
    await context.reply(formatAntiSpamConfig(result));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Pengaturan antispam gagal diproses."));
  }
}

function formatAntiSpamConfig(
  result: {
    tenantGroup: TenantGroup;
    featureSetting: TenantFeatureSetting;
    groupSetting: TenantGroupSetting;
  },
  title = "ANTISPAM DIPERBARUI",
): string {
  const modeLabel =
    ANTI_SPAM_MODE_LABELS[result.groupSetting.antiSpamMode] ??
    result.groupSetting.antiSpamMode.toLowerCase();

  return [
    uiHeader(title),
    uiField("Grup", formatNullableText(result.tenantGroup.name)),
    uiField("Kode Grup", result.tenantGroup.tenantCode),
    uiBoldField("Antispam", result.featureSetting.antiSpamEnabled ? "Aktif" : "Nonaktif"),
    uiBoldField("Mode", modeLabel),
  ].join("\n");
}
