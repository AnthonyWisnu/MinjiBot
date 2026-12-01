import { identityResolverService } from "../../../services/identity/identityResolver.service";
import type { CommandContext } from "../../../types/command";
import { normalizeUserJid } from "../../../utils/jid";

export async function ensureActiveGroup(context: CommandContext): Promise<boolean> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah ini hanya bisa digunakan di dalam grup aktif.");
    return false;
  }
  return true;
}

export async function resolveSender(context: CommandContext): Promise<string> {
  return identityResolverService.resolveCanonicalUserJid(
    context.socket,
    context.chatJid,
    context.senderUserJid,
    context.senderAltJids,
  );
}

export function tagOf(jid: string): string {
  return `@${jid.split("@")[0] ?? jid}`;
}

export function formatPct(val: number): string {
  const sign = val > 0 ? "+" : "";
  return `${sign}${val.toFixed(1)}%`;
}

export async function resolveMentionedTarget(context: CommandContext): Promise<string | null> {
  const mentioned = context.mentionedJids[0];
  if (mentioned) {
    return identityResolverService.resolveCanonicalUserJid(
      context.socket,
      context.chatJid,
      normalizeUserJid(mentioned),
    );
  }
  const quotedSender = context.message.message?.extendedTextMessage?.contextInfo?.participant;
  if (quotedSender) {
    return identityResolverService.resolveCanonicalUserJid(
      context.socket,
      context.chatJid,
      normalizeUserJid(quotedSender),
    );
  }
  return null;
}
