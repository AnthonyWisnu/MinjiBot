import { identityResolverService } from "../../../services/identity/identityResolver.service";
import type { CommandContext } from "../../../types/command";
import { formatCompactRupiah } from "../../../utils/currency";
import { sendEventBannerOrReply } from "../../../utils/eventBannerSender";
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

export function tagOf(jid: string): string {
  return `@${jid.split("@")[0] ?? jid}`;
}

export function getPushOrPhone(context: CommandContext, jid: string): string {
  const push = context.message.pushName?.trim();
  if (push && push.length > 0) return push;
  return jid.split("@")[0] ?? "Member";
}

export async function resolveOptionalTarget(context: CommandContext): Promise<string> {
  const rawTarget = context.mentionedJids[0] ?? context.quoted?.participantJid;
  if (rawTarget) {
    return identityResolverService.resolveCanonicalUserJid(
      context.socket,
      context.chatJid,
      normalizeUserJid(rawTarget),
    );
  }
  return resolveSender(context);
}

export async function replyWithOptionalDebtBanner(
  context: CommandContext,
  params: {
    sender: string;
    debtSeized: bigint;
    remainingDebt: bigint;
    headline: string;
    caption: string;
  },
): Promise<void> {
  if (params.debtSeized > 0n) {
    await sendEventBannerOrReply(context, {
      scene: "debt_collector",
      headline: params.headline,
      subjectName: getPushOrPhone(context, params.sender),
      details: [
        `Disita Otomatis: -${formatCompactRupiah(params.debtSeized)}`,
        `Sisa Utang: ${formatCompactRupiah(params.remainingDebt)}`,
        "Lunasi segera lewat .bayarutang",
      ],
      targetUserJid: params.sender,
      avatarAltJids: context.senderAltJids,
      caption: params.caption,
      mentions: [params.sender],
    });
    return;
  }

  await context.reply(params.caption, { mentions: [params.sender] });
}
