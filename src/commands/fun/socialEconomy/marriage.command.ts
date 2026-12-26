import {
  MARRIAGE_DEFAULT_DOWRY,
  socialEconomyService,
} from "../../../services/fun/socialEconomy.service";
import { identityResolverService } from "../../../services/identity/identityResolver.service";
import { avatarService } from "../../../services/media/avatar.service";
import { photoMemeService } from "../../../services/media/photoMeme.service";
import type { CommandContext } from "../../../types/command";
import { formatRupiah, parsePositiveBigIntMoneyInput } from "../../../utils/currency";
import { formatDateId } from "../../../utils/format";
import { isBotUserJid } from "../../../utils/jid";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  formatBukuNikahCaption,
  formatMarriageAcceptedCaption,
  formatProposalMessage,
} from "./marriage.formatter";
import { ensureGroup, resolveSender, tagOf } from "./socialEconomyContext";

async function sendMarriageCardMessage(
  context: CommandContext,
  rec: { userJid: string; spouseJid: string; dowryAmount: bigint; marriedAt: Date | string | number },
  caption: string,
): Promise<void> {
  const [avatarA, avatarB] = await Promise.all([
    avatarService.getAvatarWithFallback(context.socket, rec.userJid),
    avatarService.getAvatarWithFallback(context.socket, rec.spouseJid),
  ]);

  const card = await photoMemeService.renderMarriageCard({
    avatarA,
    avatarB,
    nameA: tagOf(rec.userJid),
    nameB: tagOf(rec.spouseJid),
    dowryLabel: formatRupiah(rec.dowryAmount),
    dateLabel: formatDateId(new Date(rec.marriedAt)),
  });

  await context.socket.sendMessage(
    context.chatJid,
    {
      image: card,
      mimetype: "image/png",
      caption,
      mentions: [rec.userJid, rec.spouseJid],
    },
    { quoted: context.message },
  );
}

export async function handleNikah(context: CommandContext): Promise<void> {
  if (!(await ensureGroup(context))) return;
  try {
    const rawTarget = context.mentionedJids[0] ?? context.quoted?.participantJid;
    if (!rawTarget) {
      await context.reply(
        `Tag pasangan yang ingin kamu lamar!\nFormat: .nikah @anggota [mahar]\nContoh: .nikah @anggota 1jt (default ${formatRupiah(MARRIAGE_DEFAULT_DOWRY)})`,
      );
      return;
    }

    const sender = await resolveSender(context);
    const target = await identityResolverService.resolveCanonicalUserJid(
      context.socket,
      context.chatJid,
      rawTarget,
    );

    if (isBotUserJid(context.socket, rawTarget, target)) {
      await context.reply("Minji sudah sibuk mengurus seluruh grup! Cari pasangan member di grup ini ya.");
      return;
    }

    let dowry = MARRIAGE_DEFAULT_DOWRY;
    const nonTagArgs = context.args.filter((a) => !a.startsWith("@"));
    if (nonTagArgs[0]) {
      const parsed = parsePositiveBigIntMoneyInput(nonTagArgs[0]);
      if (parsed === null) {
        await context.reply("Nominal mahar tidak valid. Contoh: .nikah @anggota 500rb");
        return;
      }
      dowry = parsed;
    }

    const proposal = await socialEconomyService.proposeMarriage(
      context.chatJid,
      sender,
      target,
      dowry,
    );
    await context.reply(
      formatProposalMessage(proposal.proposerJid, proposal.targetJid, proposal.dowry),
      { mentions: [proposal.proposerJid, proposal.targetJid] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengirim lamaran nikah."));
  }
}

export async function handleTerimaNikah(context: CommandContext): Promise<void> {
  if (!(await ensureGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const rec = await socialEconomyService.acceptMarriage(context.chatJid, sender);
    const caption = formatMarriageAcceptedCaption(
      rec.userJid,
      rec.spouseJid,
      rec.dowryAmount,
      rec.xpBonus,
    );
    await sendMarriageCardMessage(context, rec, caption);
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menerima lamaran nikah."));
  }
}

export async function handleTolakNikah(context: CommandContext): Promise<void> {
  if (!(await ensureGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const prop = socialEconomyService.declineMarriage(context.chatJid, sender);
    await context.reply(
      `${tagOf(sender)} menolak lamaran nikah dari ${tagOf(prop.proposerJid)}. Yang sabar ya!`,
      { mentions: [sender, prop.proposerJid] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menolak lamaran nikah."));
  }
}

export async function handleBukuNikah(context: CommandContext): Promise<void> {
  if (!(await ensureGroup(context))) return;
  try {
    const rawTarget = context.mentionedJids[0] ?? context.quoted?.participantJid;
    const target = rawTarget
      ? await identityResolverService.resolveCanonicalUserJid(context.socket, context.chatJid, rawTarget)
      : await resolveSender(context);

    const rec = await socialEconomyService.getMarriageRecord(context.chatJid, target);
    if (!rec) {
      await context.reply(`${tagOf(target)} belum menikah di grup ini. Lamar dulu dengan *.nikah @anggota*!`, {
        mentions: [target],
      });
      return;
    }

    await sendMarriageCardMessage(context, rec, formatBukuNikahCaption(rec.userJid, rec.spouseJid));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mencetak Buku Nikah."));
  }
}

export async function handleCerai(context: CommandContext): Promise<void> {
  if (!(await ensureGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const { formerSpouseJid } = await socialEconomyService.divorce(context.chatJid, sender);
    await context.reply(
      `${tagOf(sender)} dan ${tagOf(formerSpouseJid)} kini resmi berpisah. Semoga menemukan jalan masing-masing.`,
      { mentions: [sender, formerSpouseJid] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses perceraian."));
  }
}
