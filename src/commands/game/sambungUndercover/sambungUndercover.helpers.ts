import { logger } from "../../../config/logger";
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

export async function isAdminOrOwner(context: CommandContext): Promise<boolean> {
  if (
    context.role === "SUPER_OWNER" ||
    context.role === "TENANT_OWNER" ||
    context.role === "TENANT_ADMIN"
  ) {
    return true;
  }
  return identityResolverService.isGroupAdmin(
    context.socket,
    context.chatJid,
    context.senderUserJid,
    context.senderAltJids,
  );
}

export async function sendUndercoverDms(
  context: CommandContext,
  payloads: readonly { userJid: string; text: string }[],
): Promise<string[]> {
  const failedDms: string[] = [];
  for (const dm of payloads) {
    try {
      await context.socket.sendMessage(dm.userJid, { text: dm.text });
    } catch (err: unknown) {
      logger.warn({ err, targetJid: dm.userJid }, "Gagal mengirim DM kata Undercover");
      failedDms.push(dm.userJid);
    }
  }
  return failedDms;
}
