import { logger } from "../../../config/logger";
import type { WerewolfSession } from "../../../services/game/werewolf.service";
import { identityResolverService } from "../../../services/identity/identityResolver.service";
import type { CommandContext } from "../../../types/command";

export function tagOf(jid: string): string {
  return `@${jid.split("@")[0] ?? jid}`;
}

export function collectPlayerJids(session: WerewolfSession): string[] {
  return session.players.map((p) => p.userJid);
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

export function parseSlotNumber(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/^#/, "").trim();
  if (!/^\d+$/.test(cleaned)) return null;
  const num = Number.parseInt(cleaned, 10);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

export async function sendDmPayloads(
  context: CommandContext,
  payloads: readonly { userJid: string; text: string }[],
): Promise<string[]> {
  const failedJids: string[] = [];
  for (const item of payloads) {
    try {
      await context.socket.sendMessage(item.userJid, { text: item.text });
    } catch (error: unknown) {
      logger.warn({ err: error, targetJid: item.userJid }, "Gagal mengirim DM peran Werewolf");
      failedJids.push(item.userJid);
    }
  }
  return failedJids;
}
