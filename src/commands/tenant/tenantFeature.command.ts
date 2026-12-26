import type { TenantFeatureSetting, TenantGroup } from "@prisma/client";

import { tenantFeatureService } from "../../services/tenant/tenantFeature.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { formatNullableText } from "../../utils/format";
import { uiBoldField, uiField, uiHeader, uiSection, uiUsage } from "../../utils/mobileUi";
import { formatUserSafeError } from "../../utils/userSafeError";

export const tenantFeatureCommands: CommandDefinition[] = [
  {
    name: "feature",
    execute: handleFeature,
  },
];

async function handleFeature(context: CommandContext): Promise<void> {
  try {
    const [featureText, enabledText] = context.args;
    if (!featureText || !enabledText) {
      await context.reply(
        uiUsage("FITUR GRUP", ".feature <fitur> <on|off>", [
          ".feature game on",
          ".feature antilink off",
        ]),
      );
      return;
    }

    const tenantGroup = await tenantFeatureService.resolveManagedTenant({
      actorJid: context.senderUserJid,
      actorRole: context.role,
      tenantGroup: context.tenantGroup,
      isGroup: context.isGroup,
    });
    const feature = tenantFeatureService.parseFeatureKey(featureText);
    const enabled = tenantFeatureService.parseFeatureEnabled(enabledText);
    const setting = await tenantFeatureService.updateFeature({
      actorJid: context.senderUserJid,
      actorRole: context.role,
      tenantGroup,
      feature,
      enabled,
    });

    await context.reply(formatFeatureUpdated(tenantGroup, setting));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Pengaturan fitur gagal diproses."));
  }
}

function formatFeatureUpdated(tenantGroup: TenantGroup, setting: TenantFeatureSetting): string {
  return [
    uiHeader("FITUR GRUP DIPERBARUI"),
    uiField("Grup", formatNullableText(tenantGroup.name)),
    uiField("Kode Grup", tenantGroup.tenantCode),
    "",
    uiSection("Status Fitur"),
    uiBoldField("Downloader", formatEnabled(setting.downloaderEnabled)),
    uiBoldField("HD", formatEnabled(setting.hdEnabled)),
    uiBoldField("Game", formatEnabled(setting.gameEnabled)),
    uiBoldField("Welcome", formatEnabled(setting.welcomeEnabled)),
    uiBoldField("Goodbye", formatEnabled(setting.goodbyeEnabled)),
    uiBoldField("Antilink", formatEnabled(setting.antiLinkEnabled)),
    uiBoldField("Antispam", formatEnabled(setting.antiSpamEnabled)),
    uiBoldField("Pengingat", formatEnabled(setting.reminderEnabled)),
    uiBoldField("Tag All", formatEnabled(setting.tagAllEnabled)),
    uiBoldField("Anti-Delete", formatEnabled(setting.antiDeleteEnabled)),
    uiBoldField("Anti-Raid", formatEnabled(setting.antiRaidEnabled)),
    uiBoldField("Auto BMKG", formatEnabled(setting.bmkgEnabled)),
  ].join("\n");
}

function formatEnabled(enabled: boolean): string {
  return enabled ? "Aktif" : "Nonaktif";
}
