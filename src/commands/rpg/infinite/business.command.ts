import { identityResolverService } from "../../../services/identity/identityResolver.service";
import {
  BUSINESS_CAPITAL_PER_PERSON,
  rpgGroupInteractionService,
} from "../../../services/rpg/rpgGroupInteraction.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { absBigInt, formatRemainingDuration, formatRupiah } from "../../../utils/currency";
import { getBotCanonicalJids, normalizeUserJid } from "../../../utils/jid";
import { uiBoldField, uiBullet, uiField, uiHeader } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";

function tagOf(jid: string): string {
  return `@${jid.split("@")[0] ?? jid}`;
}

async function resolveSender(context: CommandContext): Promise<string> {
  return identityResolverService.resolveCanonicalUserJid(
    context.socket,
    context.chatJid,
    context.senderUserJid,
    context.senderAltJids,
  );
}

async function handleBusiness(context: CommandContext): Promise<void> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah RPG ini hanya bisa digunakan di grup aktif.");
    return;
  }

  const rawTargets: string[] = [...context.mentionedJids];
  if (rawTargets.length === 0 && context.quoted?.participantJid) {
    rawTargets.push(context.quoted.participantJid);
  }
  if (rawTargets.length === 0) {
    await context.reply(
      [
        uiHeader("PATUNGAN BISNIS GRUP"),
        uiBoldField("Modal per Orang", formatRupiah(BUSINESS_CAPITAL_PER_PERSON)),
        "Tag 1 sampai 3 teman grup untuk mengirim undangan patungan.",
        uiField("Contoh", "*.berbisnis @teman1 @teman2*"),
      ].join("\n"),
    );
    return;
  }

  try {
    const sender = await resolveSender(context);
    const botJids = getBotCanonicalJids(context.socket);
    const resolvedPartners: string[] = [];

    for (const raw of rawTargets) {
      const canonical = await identityResolverService.resolveCanonicalUserJid(
        context.socket,
        context.chatJid,
        normalizeUserJid(raw),
      );
      if (botJids.has(canonical)) {
        await context.reply("Bot tidak bisa diajak patungan bisnis, tag member grup lain ya!");
        return;
      }
      resolvedPartners.push(canonical);
    }

    const invite = await rpgGroupInteractionService.initiateGroupBusiness(
      context.chatJid,
      sender,
      resolvedPartners,
    );
    const tags = invite.invitedPartners.map(tagOf).join(", ");
    await context.reply(
      [
        uiHeader("UNDANGAN PATUNGAN BISNIS"),
        uiField("Pengundang", tagOf(invite.initiatorJid)),
        uiField("Mitra", tags),
        uiBoldField("Modal", `${formatRupiah(invite.capitalPerPerson)} per orang`),
        "",
        `Semua mitra di atas wajib ketik *.terimabisnis* (atau *.tolakbisnis*) dalam *${formatRemainingDuration(invite.expiresInMs)}*.`,
      ].join("\n"),
      { mentions: [invite.initiatorJid, ...invite.invitedPartners] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengirim undangan patungan bisnis."));
  }
}

async function handleAcceptBusiness(context: CommandContext): Promise<void> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah RPG ini hanya bisa digunakan di grup aktif.");
    return;
  }

  try {
    const sender = await resolveSender(context);
    const accepted = await rpgGroupInteractionService.acceptGroupBusiness(context.chatJid, sender);
    if (!accepted.completed || !accepted.result) {
      const waitingTags = accepted.pendingPartners.map(tagOf).join(", ");
      await context.reply(
        `${tagOf(sender)} menyetujui patungan bisnis! Menunggu persetujuan: ${waitingTags}`,
        { mentions: [sender, ...accepted.pendingPartners] },
      );
      return;
    }

    const res = accepted.result;
    const teamTags = res.participants.map(tagOf).join(", ");
    await context.reply(
      [
        uiHeader(res.profitable ? "BISNIS UNTUNG BESAR" : "BISNIS KENA KOREKSI"),
        uiBoldField("Usaha", res.ventureName),
        uiField("Mitra", teamTags),
        "",
        res.profitable
          ? uiBullet(uiBoldField("Profit per Orang", `+${formatRupiah(res.netDeltaPerPerson)}`))
          : uiBullet(uiBoldField("Rugi per Orang", `-${formatRupiah(absBigInt(res.netDeltaPerPerson))}`)),
        uiBullet(uiField("XP per Orang", `+${String(res.xpGained)} XP`)),
      ].join("\n"),
      { mentions: res.participants },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menyetujui patungan bisnis."));
  }
}

async function handleRejectBusiness(context: CommandContext): Promise<void> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah RPG ini hanya bisa digunakan di grup aktif.");
    return;
  }

  try {
    const sender = await resolveSender(context);
    const { initiatorJid } = rpgGroupInteractionService.rejectGroupBusiness(context.chatJid, sender);
    await context.reply(
      `Undangan patungan bisnis dari ${tagOf(initiatorJid)} dibatalkan oleh ${tagOf(sender)}.`,
      { mentions: [initiatorJid, sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menolak patungan bisnis."));
  }
}

export const businessCommands: CommandDefinition[] = [
  { name: "berbisnis", aliases: ["bisnis"], execute: handleBusiness },
  { name: "terimabisnis", aliases: ["acceptbisnis"], execute: handleAcceptBusiness },
  { name: "tolakbisnis", aliases: ["batalbisnis"], execute: handleRejectBusiness },
];
