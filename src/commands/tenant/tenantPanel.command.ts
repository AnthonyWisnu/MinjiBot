import { tenantPanelService } from "../../services/tenant/tenantPanel.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { formatUserSafeError } from "../../utils/userSafeError";

export const tenantPanelCommands: CommandDefinition[] = [
  {
    name: "panel",
    aliases: ["tenantstatus", "infosewa", "status"],
    execute: handlePanel,
  },
];

async function handlePanel(context: CommandContext): Promise<void> {
  try {
    const result = await tenantPanelService.renderPanel(context);
    await context.reply(result.message, { mentions: result.mentions });
  } catch (error: unknown) {
    context.markFailed?.("error");
    await context.reply(formatPanelError(error));
  }
}

function formatPanelError(error: unknown): string {
  return formatUserSafeError(error, "Gagal memuat dashboard grup. Silakan coba lagi.");
}
