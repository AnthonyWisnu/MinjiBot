import { identityResolverService } from "../../../services/identity/identityResolver.service";
import type { CommandContext } from "../../../types/command";
import {
  extractContactCandidateJids,
  getBotCanonicalJids,
  isPhoneUserJid,
  normalizeUserJid,
} from "../../../utils/jid";

export function tagOf(jid: string): string {
  return `@${jid.split("@")[0] ?? jid}`;
}

export async function ensureDramaGroup(
  context: CommandContext,
  commandLabel: string,
): Promise<boolean> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply(`Perintah ${commandLabel} hanya bisa digunakan di grup aktif.`);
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

export async function getActiveGroupHumanJids(context: CommandContext): Promise<string[]> {
  const meta = await identityResolverService.getGroupMetadata(context.socket, context.chatJid);
  if (!meta?.participants) {
    return [];
  }
  const botJids = getBotCanonicalJids(context.socket);
  const result = new Set<string>();

  for (const p of meta.participants) {
    const candidates = extractContactCandidateJids(p);
    if (candidates.some((c) => botJids.has(c))) continue;
    const phone = candidates.find((c) => isPhoneUserJid(c));
    const chosen = phone ?? candidates[0];
    if (chosen) {
      result.add(normalizeUserJid(chosen));
    }
  }
  return [...result];
}

export async function resolveSingleTarget(context: CommandContext): Promise<string> {
  const raw = context.mentionedJids[0] ?? context.quoted?.participantJid;
  if (raw) {
    return identityResolverService.resolveCanonicalUserJid(context.socket, context.chatJid, raw);
  }
  return resolveSender(context);
}

export async function resolvePairTargets(context: CommandContext): Promise<[string, string] | null> {
  if (context.mentionedJids.length >= 2 && context.mentionedJids[0] && context.mentionedJids[1]) {
    const a = await identityResolverService.resolveCanonicalUserJid(
      context.socket,
      context.chatJid,
      context.mentionedJids[0],
    );
    const b = await identityResolverService.resolveCanonicalUserJid(
      context.socket,
      context.chatJid,
      context.mentionedJids[1],
    );
    return [a, b];
  }

  const single = context.mentionedJids[0] ?? context.quoted?.participantJid;
  if (single) {
    const a = await resolveSender(context);
    const b = await identityResolverService.resolveCanonicalUserJid(
      context.socket,
      context.chatJid,
      single,
    );
    return [a, b];
  }

  return null;
}
