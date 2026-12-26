import { coupleService } from "../../../services/fun/couple.service";
import { identityResolverService } from "../../../services/identity/identityResolver.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import {
  extractContactCandidateJids,
  getBotCanonicalJids,
  isPhoneUserJid,
} from "../../../utils/jid";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  formatCoupleAcceptedReply,
  formatCoupleBreakupReply,
  formatCoupleRejectedReply,
  formatCoupleStatusReply,
  formatProposalReply,
  formatRandomMatchReply,
} from "./couple.formatter";
import {
  ensureActiveGroup,
  resolveCanonicalSender,
  resolveTaggedOnlyTarget,
  tag,
} from "./funContext";

async function handleTembak(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;

  try {
    const targetJid = await resolveTaggedOnlyTarget(context);
    if (!targetJid) {
      await context.reply("Tag atau reply orang yang mau kamu tembak!\nContoh: .tembak @anggota");
      return;
    }

    const botJids = getBotCanonicalJids(context.socket);
    if (botJids.has(targetJid)) {
      await context.reply("Maaf ya, MinjiBot lagi fokus melayani grup dulu!");
      return;
    }

    const senderJid = await resolveCanonicalSender(context);
    const proposal = await coupleService.propose(context.chatJid, senderJid, targetJid);
    await context.reply(formatProposalReply(proposal.proposerJid, proposal.targetJid), {
      mentions: [proposal.proposerJid, proposal.targetJid],
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengirim lamaran."));
  }
}

async function handleTerima(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;

  try {
    const senderJid = await resolveCanonicalSender(context);
    const expectedProposer = (await resolveTaggedOnlyTarget(context)) ?? undefined;
    const res = await coupleService.acceptProposal(context.chatJid, senderJid, expectedProposer);
    await context.reply(formatCoupleAcceptedReply(res), {
      mentions: [res.proposerJid, res.targetJid],
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menerima lamaran."));
  }
}

async function handleTolak(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;

  try {
    const senderJid = await resolveCanonicalSender(context);
    const expectedProposer = (await resolveTaggedOnlyTarget(context)) ?? undefined;
    const rejected = coupleService.rejectProposal(context.chatJid, senderJid, expectedProposer);
    await context.reply(formatCoupleRejectedReply(rejected.proposerJid, rejected.targetJid), {
      mentions: [rejected.proposerJid, rejected.targetJid],
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menolak lamaran."));
  }
}

async function handlePutus(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;

  try {
    const senderJid = await resolveCanonicalSender(context);
    const res = await coupleService.breakUp(context.chatJid, senderJid);
    await context.reply(formatCoupleBreakupReply(res.userJid, res.exPartnerJid), {
      mentions: [res.userJid, res.exPartnerJid],
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses putus."));
  }
}

async function handleCekPacar(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;

  try {
    const tagged = await resolveTaggedOnlyTarget(context);
    const targetJid = tagged ?? (await resolveCanonicalSender(context));
    const status = await coupleService.checkPartner(context.chatJid, targetJid);

    if (!status.partnerJid) {
      await context.reply(
        `${tag(status.userJid)} saat ini masih *Jomblo* di grup ini. Yuk pakai .tembak @anggota!`,
        { mentions: [status.userJid] },
      );
      return;
    }

    await context.reply(
      formatCoupleStatusReply(status.userJid, status.partnerJid, status.durationText ?? undefined),
      { mentions: [status.userJid, status.partnerJid] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengecek status pasangan."));
  }
}

async function handleJodoh(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;

  try {
    const metadata = await identityResolverService.getGroupMetadata(context.socket, context.chatJid);
    const botJids = getBotCanonicalJids(context.socket);

    const participantJids: string[] = [];
    for (const participant of metadata?.participants ?? []) {
      const candidates = extractContactCandidateJids(participant);
      if (candidates.some((c) => botJids.has(c))) {
        continue;
      }
      const preferred = candidates.find((c) => isPhoneUserJid(c)) ?? candidates[0];
      if (preferred) {
        participantJids.push(preferred);
      }
    }

    const match = coupleService.pickRandomMatch(participantJids);
    await context.reply(formatRandomMatchReply(match), {
      mentions: [match.firstJid, match.secondJid],
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal meramal jodoh grup."));
  }
}

export const coupleCommands: CommandDefinition[] = [
  { name: "tembak", execute: handleTembak },
  { name: "terima", execute: handleTerima },
  { name: "tolak", execute: handleTolak },
  { name: "putus", execute: handlePutus },
  { name: "cekpacar", aliases: ["pacar"], execute: handleCekPacar },
  { name: "jodoh", execute: handleJodoh },
];
