import { identityResolverService } from "../../../services/identity/identityResolver.service";
import type { CommandContext } from "../../../types/command";
import { normalizeUserJid } from "../../../utils/jid";

export async function ensureActiveGroup(context: CommandContext): Promise<boolean> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah ini hanya bisa digunakan di grup aktif.");
    return false;
  }
  return true;
}

export async function resolveCanonicalSender(context: CommandContext): Promise<string> {
  return identityResolverService.resolveCanonicalUserJid(
    context.socket,
    context.chatJid,
    context.senderUserJid,
    context.senderAltJids,
  );
}

export async function resolveOptionalTarget(
  context: CommandContext,
): Promise<{ jid: string; label: string; mentions: string[] }> {
  let rawTarget: string | null = null;
  if (context.mentionedJids.length > 0 && context.mentionedJids[0]) {
    rawTarget = normalizeUserJid(context.mentionedJids[0]);
  } else if (context.quoted?.participantJid) {
    rawTarget = normalizeUserJid(context.quoted.participantJid);
  }

  if (rawTarget) {
    const canonical = await identityResolverService.resolveCanonicalUserJid(
      context.socket,
      context.chatJid,
      rawTarget,
    );
    const phone = canonical.split("@")[0] ?? canonical;
    return { jid: canonical, label: `@${phone}`, mentions: [canonical] };
  }

  const freeText = context.argsText.trim();
  if (freeText.length > 0 && !freeText.startsWith("@")) {
    return { jid: freeText.toLowerCase(), label: freeText, mentions: [] };
  }

  const senderJid = await resolveCanonicalSender(context);
  const phone = senderJid.split("@")[0] ?? senderJid;
  return { jid: senderJid, label: `@${phone}`, mentions: [senderJid] };
}

export async function resolveTaggedOnlyTarget(context: CommandContext): Promise<string | null> {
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

  if (!rawTarget) {
    return null;
  }

  return identityResolverService.resolveCanonicalUserJid(
    context.socket,
    context.chatJid,
    rawTarget,
  );
}

export function tag(jid: string): string {
  return `@${jid.split("@")[0] ?? jid}`;
}
