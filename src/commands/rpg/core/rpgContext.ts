import { identityResolverService } from "../../../services/identity/identityResolver.service";
import type { CommandContext } from "../../../types/command";
import { isBotUserJid, normalizeUserJid } from "../../../utils/jid";

/** Memastikan perintah dijalankan di dalam grup tenant aktif. */
export async function ensureActiveGroup(context: CommandContext): Promise<boolean> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah ini hanya bisa digunakan di grup aktif.");
    return false;
  }
  return true;
}

/** Menyelesaikan JID kanonik pengirim pesan di dalam grup. */
export async function resolveCanonicalSender(context: CommandContext): Promise<string> {
  return identityResolverService.resolveCanonicalUserJid(
    context.socket,
    context.chatJid,
    context.senderUserJid,
    context.senderAltJids,
  );
}

/** Menyelesaikan JID target member dari mention, reply, atau nomor argumen pertama. */
export async function resolveTargetMemberJid(context: CommandContext): Promise<string | null> {
  let rawTarget: string | null = null;
  if (context.mentionedJids.length > 0 && context.mentionedJids[0]) {
    rawTarget = normalizeUserJid(context.mentionedJids[0]);
  } else if (context.quoted?.participantJid) {
    rawTarget = normalizeUserJid(context.quoted.participantJid);
  } else if (context.args[0]) {
    const raw = context.args[0].replace(/^@/, "").trim();
    if (/^\d{8,15}$/.test(raw)) {
      rawTarget = normalizeUserJid(`${raw}@s.whatsapp.net`);
    }
  }

  if (!rawTarget) {
    return null;
  }

  return identityResolverService.resolveCanonicalUserJid(
    context.socket,
    context.chatJid,
    rawTarget,
  );
}

/** Menyelesaikan target member opsional dari mention atau reply, atau fallback ke pengirim. */
export async function resolveOptionalTargetUser(
  context: CommandContext,
  fallbackUserJid: string,
): Promise<string> {
  const rawTarget = context.mentionedJids[0] ?? context.quoted?.participantJid;
  if (!rawTarget) {
    return fallbackUserJid;
  }
  return identityResolverService.resolveCanonicalUserJid(
    context.socket,
    context.chatJid,
    rawTarget,
  );
}

/** Membentuk tag mention WhatsApp sederhana dari JID pengguna. */
export function phoneTag(jid: string): string {
  return `@${jid.split("@")[0] ?? jid}`;
}

/** Mengambil nama tampilan pengirim dari pushName atau potongan JID. */
export function resolveDisplayName(
  context: CommandContext,
  userJid: string,
  fallback: string,
): string {
  const pushName = context.message.pushName?.trim();
  return pushName && pushName.length > 0 ? pushName : (userJid.split("@")[0] ?? fallback);
}

/** Memeriksa apakah target aksi merupakan akun bot sendiri. */
export function isBotTarget(context: CommandContext, targetJid: string): boolean {
  return isBotUserJid(
    context.socket,
    context.mentionedJids[0],
    context.quoted?.participantJid,
    targetJid,
  );
}
