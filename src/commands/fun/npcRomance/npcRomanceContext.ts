import { identityResolverService } from "../../../services/identity/identityResolver.service";
import type { CommandContext } from "../../../types/command";

export function tagOf(jid: string): string {
  return `@${jid.split("@")[0] ?? jid}`;
}

export async function resolveSender(context: CommandContext): Promise<string> {
  return identityResolverService.resolveCanonicalUserJid(
    context.socket,
    context.chatJid,
    context.senderUserJid,
    context.senderAltJids,
  );
}

export async function ensureActiveGroup(context: CommandContext): Promise<boolean> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah ini hanya bisa digunakan di grup aktif.");
    return false;
  }
  return true;
}
