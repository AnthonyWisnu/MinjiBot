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

export async function resolveTargetMember(context: CommandContext): Promise<string | null> {
  let rawTarget: string | null = null;
  if (context.mentionedJids.length > 0 && context.mentionedJids[0]) {
    rawTarget = normalizeUserJid(context.mentionedJids[0]);
  } else if (context.quoted?.participantJid) {
    rawTarget = normalizeUserJid(context.quoted.participantJid);
  } else if (context.args[0]) {
    const cleaned = context.args[0].replace(/^@/, "").trim();
    if (/^\d{8,15}$/.test(cleaned)) {
      rawTarget = normalizeUserJid(`${cleaned}@s.whatsapp.net`);
    }
  }
  if (!rawTarget) return null;
  return identityResolverService.resolveCanonicalUserJid(context.socket, context.chatJid, rawTarget);
}

export function extractTargetedAmountArg(context: CommandContext): string | undefined {
  if (context.mentionedJids.length > 0) {
    return context.args.find((a) => !a.startsWith("@"));
  }
  return context.quoted?.participantJid ? context.args[0] : context.args[1];
}

export function tagOf(jid: string): string {
  return `@${jid.split("@")[0] ?? jid}`;
}

export function getDisplayName(context: CommandContext, jid: string): string {
  const push = context.message.pushName?.trim();
  if (push && push.length > 0) return push;
  return jid.split("@")[0] ?? "Sultan";
}

export function isAdminRole(context: CommandContext): boolean {
  return (
    context.role === "SUPER_OWNER" ||
    context.role === "TENANT_OWNER" ||
    context.role === "TENANT_ADMIN"
  );
}
