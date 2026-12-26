import type { TenantFeatureSetting, TenantGroup } from "@prisma/client";

import { antiDeleteService } from "../../services/moderation/antiDelete.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { formatNullableText } from "../../utils/format";
import { uiBoldField, uiField, uiHeader, uiUsage } from "../../utils/mobileUi";
import { formatUserSafeError } from "../../utils/userSafeError";

export const antiDeleteCommands: CommandDefinition[] = [
  {
    name: "antidelete",
    execute: handleAntiDelete,
  },
];

async function handleAntiDelete(context: CommandContext): Promise<void> {
  try {
    const [statusText] = context.args;
    if (!statusText) {
      await context.reply(
        uiUsage("ANTI-DELETE", ".antidelete <on|off>", [".antidelete on", ".antidelete off"]),
      );
      return;
    }

    const enabled = antiDeleteService.parseAntiDeleteToggle(statusText);
    const result = await antiDeleteService.setAntiDeleteEnabled(context, enabled);

    await context.reply(formatAntiDeleteConfig(result.tenantGroup, result.featureSetting));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Pengaturan anti-delete gagal diproses."));
  }
}

function formatAntiDeleteConfig(
  tenantGroup: TenantGroup,
  featureSetting: TenantFeatureSetting,
): string {
  return [
    uiHeader("ANTI-DELETE DIPERBARUI"),
    uiField("Grup", formatNullableText(tenantGroup.name)),
    uiField("Kode Grup", tenantGroup.tenantCode),
    uiBoldField("Anti-Delete", featureSetting.antiDeleteEnabled ? "Aktif" : "Nonaktif"),
  ].join("\n");
}
