import { roleGuard } from "../../guards/roleGuard";
import { identityResolverService } from "../../services/identity/identityResolver.service";
import { tenantAdminService } from "../../services/tenant/tenantAdmin.service";
import type { CommandContext } from "../../types/command";
import { normalizeUserJid } from "../../utils/jid";

export async function resolveProfileTargetInfo(
  context: CommandContext,
  rawJid: string,
  extraAltJids: string[] = [],
): Promise<{ userJid: string; phone: string; mentions: string[]; avatarAltJids: string[] }> {
  const canonicalJid = await identityResolverService.resolveCanonicalUserJid(
    context.socket,
    context.chatJid,
    rawJid,
    extraAltJids,
  );
  const mentions = [canonicalJid];
  const normRaw = normalizeUserJid(rawJid);
  if (normRaw && normRaw !== canonicalJid) mentions.push(normRaw);

  const altSet = new Set<string>(mentions);
  for (const alt of extraAltJids) {
    const normAlt = normalizeUserJid(alt);
    if (normAlt) altSet.add(normAlt);
  }
  try {
    const metadata = await identityResolverService.getGroupMetadata(context.socket, context.chatJid);
    if (metadata) {
      for (const cand of identityResolverService.getCanonicalCandidateSet(metadata, rawJid)) {
        altSet.add(cand);
      }
    }
  } catch { /* ignore metadata lookup failure */ }

  return {
    userJid: canonicalJid,
    phone: canonicalJid.split("@")[0] ?? canonicalJid,
    mentions,
    avatarAltJids: [...altSet],
  };
}

export async function resolveProfileMemberRole(
  context: CommandContext,
  targetUserJid: string,
  mentions: string[],
): Promise<string> {
  if (roleGuard.isSuperOwner(targetUserJid) || mentions.some((j) => roleGuard.isSuperOwner(j))) {
    return "Super Owner (Master)";
  }
  const ownerJid = context.tenantGroup?.ownerJid;
  if (ownerJid && (normalizeUserJid(ownerJid) === targetUserJid || mentions.includes(normalizeUserJid(ownerJid)))) {
    return "Owner Tenant";
  }
  try {
    if (await tenantAdminService.isTenantAdmin(context.chatJid, targetUserJid)) return "Tenant Admin";
  } catch { /* ignore */ }
  if (context.isGroup) {
    try {
      if (await identityResolverService.isGroupAdmin(context.socket, context.chatJid, targetUserJid)) return "Admin Grup";
    } catch { /* ignore */ }
  }
  return "Member Grup";
}
