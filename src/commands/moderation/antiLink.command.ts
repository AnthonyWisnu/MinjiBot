import type { TenantFeatureSetting, TenantGroup } from "@prisma/client";

import { antiLinkService } from "../../services/moderation/antiLink.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { formatNullableText } from "../../utils/format";
import { uiBoldField, uiField, uiHeader, uiUsage } from "../../utils/mobileUi";
import { formatUserSafeError } from "../../utils/userSafeError";

export const antiLinkCommands: CommandDefinition[] = [
  {
    name: "antilink",
    execute: handleAntiLink,
  },
];

async function handleAntiLink(context: CommandContext): Promise<void> {
  try {
    const [statusText] = context.args;
    if (!statusText) {
      await context.reply(
        uiUsage("ANTILINK", ".antilink <on|off>", [".antilink on", ".antilink off"]),
      );
      return;
    }

    const enabled = antiLinkService.parseAntiLinkToggle(statusText);
    const result = await antiLinkService.setAntiLinkEnabled(context, enabled);

    await context.reply(formatAntiLinkConfig(result.tenantGroup, result.featureSetting));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Pengaturan antilink gagal diproses."));
  }
}

function formatAntiLinkConfig(
  tenantGroup: TenantGroup,
  featureSetting: TenantFeatureSetting,
): string {
  return [
    uiHeader("ANTILINK DIPERBARUI"),
    uiField("Grup", formatNullableText(tenantGroup.name)),
    uiField("Kode Grup", tenantGroup.tenantCode),
    uiBoldField("Antilink", featureSetting.antiLinkEnabled ? "Aktif" : "Nonaktif"),
  ].join("\n");
}
