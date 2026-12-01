import { rpgEconomyService } from "../../../services/rpg/rpgEconomy.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  formatCooldownSummaryMessage,
  type CooldownViewMode,
} from "./cooldownStatus.formatter";
import {
  ensureActiveGroup,
  resolveCanonicalSender,
  resolveOptionalTargetUser,
} from "./rpgContext";

function resolveCooldownMode(args: readonly string[]): CooldownViewMode {
  for (const arg of args) {
    const tok = arg.trim().toLowerCase();
    if (tok === "terkunci" || tok === "kunci" || tok === "locked") return "locked";
    if (tok === "all" || tok === "semua") return "all";
  }
  return "default";
}

async function handleCooldown(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) {
    return;
  }

  try {
    const senderJid = await resolveCanonicalSender(context);
    const targetJid = await resolveOptionalTargetUser(context, senderJid);
    const mode = resolveCooldownMode(context.args);
    const summary = await rpgEconomyService.getCooldownSummary(context.chatJid, targetJid);
    await context.reply(formatCooldownSummaryMessage(targetJid, summary, mode), {
      mentions: [targetJid],
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengambil status cooldown."));
  }
}

export const cooldownStatusCommands: CommandDefinition[] = [
  { name: "cooldown", aliases: ["cd"], execute: handleCooldown },
];
