import { groupMemberProfileRepository } from "../repositories/groupMemberProfile.repository";
import { identityResolverService } from "../services/identity/identityResolver.service";
import type { CommandContext } from "../types/command";
import { getIdentityCandidateJids } from "./jid";

/**
 * Validasi otorisasi command media/kreatif di chat grup atau Direct Message (DM).
 * - Di dalam grup: selalu lolos (pembatasan tenant/fitur ditangani oleh TenantGuard & FeatureGuard).
 * - Di dalam DM:
 *   - SUPER_OWNER: selalu lolos.
 *   - TENANT_OWNER: lolos jika memiliki setidaknya satu tenant aktif (diverifikasi oleh RoleGuard & repository).
 *   - MEMBER biasa: lolos HANYA jika terdaftar di & masih menjadi peserta aktif grup tenant tersebut.
 */
export async function isMediaCommandAllowed(context: CommandContext): Promise<boolean> {
  if (context.isGroup) {
    return true;
  }

  if (context.role === "SUPER_OWNER" || context.role === "TENANT_OWNER") {
    return true;
  }

  const candidateJids = getIdentityCandidateJids(context.senderUserJid, context.senderAltJids);
  const canCheckLiveMembership =
    typeof (context.socket as { groupMetadata?: unknown } | undefined)?.groupMetadata === "function";

  for (const jid of candidateJids) {
    const activeProfiles = await groupMemberProfileRepository.findActiveByUser(jid);
    if (activeProfiles.length === 0) continue;
    if (!canCheckLiveMembership) {
      return true;
    }
    for (const prof of activeProfiles) {
      if (
        await identityResolverService.isGroupMember(
          context.socket,
          prof.groupJid,
          context.senderUserJid,
          context.senderAltJids,
        )
      ) {
        return true;
      }
    }
  }

  return false;
}

export async function ensureMediaCommandAllowed(context: CommandContext): Promise<boolean> {
  if (await isMediaCommandAllowed(context)) {
    return true;
  }
  context.markFailed?.("rejected");
  await context.reply(
    "Fitur ini hanya tersedia di grup aktif atau chat pribadi anggota grup aktif.",
  );
  return false;
}
