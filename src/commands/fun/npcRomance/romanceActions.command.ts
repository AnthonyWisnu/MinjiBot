import { npcRomanceService } from "../../../services/fun/npcRomance.service";
import type { CommandContext } from "../../../types/command";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveGroup, resolveSender } from "./npcRomanceContext";
import {
  formatDateMessage,
  formatMarryNpcMessage,
  formatProposeAccepted,
  formatProposeRejected,
} from "./romanceActions.formatter";

export async function handleTembakNpc(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const res = await npcRomanceService.proposeToNpc(
      context.chatJid,
      sender,
      context.argsText.trim() || undefined,
    );

    if (res.accepted) {
      await context.reply(formatProposeAccepted(sender, res), { mentions: [sender] });
      return;
    }

    await context.reply(formatProposeRejected(sender, res), { mentions: [sender] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menembak karakter NPC."));
  }
}

export async function handleKencanNpc(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const res = await npcRomanceService.dateNpcPartner(
      context.chatJid,
      sender,
      context.argsText.trim() || undefined,
    );
    await context.reply(formatDateMessage(sender, res), { mentions: [sender] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal berkencan dengan pasangan NPC."));
  }
}

export async function handleNikahNpc(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const args = context.args.map((a) => a.trim()).filter(Boolean);
    const last = args[args.length - 1]?.toLowerCase();
    let requestedRelation: string | undefined;
    let queryParts = args;
    if (last && ["istri", "suami", "waifu", "husbando", "wife", "husband"].includes(last)) {
      requestedRelation = last;
      queryParts = args.slice(0, -1);
    }

    const res = await npcRomanceService.marryNpcPartner(
      context.chatJid,
      sender,
      queryParts.join(" ") || undefined,
      requestedRelation,
    );
    await context.reply(formatMarryNpcMessage(sender, res), { mentions: [sender] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menikahi karakter NPC."));
  }
}
