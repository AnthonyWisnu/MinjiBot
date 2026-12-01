import { roleGuard } from "../../../guards/roleGuard";
import { identityResolverService } from "../../../services/identity/identityResolver.service";
import type { CommandContext } from "../../../types/command";
import { parsePositiveBigIntMoneyInput } from "../../../utils/currency";
import { getIdentityCandidateJids, normalizeUserJid } from "../../../utils/jid";

export function isSuperOwner(context: CommandContext): boolean {
  if (context.role === "SUPER_OWNER") {
    return true;
  }
  const senderJids = getIdentityCandidateJids(context.senderUserJid, context.senderAltJids);
  return senderJids.some((jid) => roleGuard.isSuperOwner(jid));
}

export function parseTarget(context: CommandContext): string | null {
  return context.mentionedJids[0] ?? context.quoted?.participantJid ?? null;
}

export async function resolveAdminTargetJid(
  context: CommandContext,
  allowSelf = false,
): Promise<string | null> {
  const raw = parseTarget(context) ?? (allowSelf ? context.senderUserJid : null);
  if (!raw) return null;
  try {
    return await identityResolverService.resolveCanonicalUserJid(
      context.socket,
      context.chatJid,
      raw,
      allowSelf ? context.senderAltJids : [],
    );
  } catch {
    return normalizeUserJid(raw);
  }
}

export function parseMoneyInputArg(context: CommandContext, allowZero = false): bigint | null {
  for (const arg of context.args) {
    if (arg.startsWith("@")) continue;
    if (allowZero && arg.trim() === "0") {
      return 0n;
    }
    const parsed = parsePositiveBigIntMoneyInput(arg);
    if (parsed !== null) {
      return parsed;
    }
  }
  return null;
}

export function parseAmount(context: CommandContext): number | null {
  const raw = context.args.find((arg) => /^\d+$/.test(arg));
  if (!raw) return null;
  return parseInt(raw, 10);
}

export async function requireSuperOwnerGroup(context: CommandContext): Promise<boolean> {
  if (!isSuperOwner(context)) {
    await context.reply("Perintah ini hanya bisa digunakan oleh Super Owner.");
    return false;
  }
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah ini hanya bisa digunakan di grup aktif.");
    return false;
  }
  return true;
}
