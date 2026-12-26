import { werewolfService } from "../../../services/game/werewolf.service";
import { identityResolverService } from "../../../services/identity/identityResolver.service";
import type { CommandContext } from "../../../types/command";
import { normalizeUserJid } from "../../../utils/jid";
import {
  formatDayResolutionMessage,
  formatNightResolutionMessage,
  formatStatusMessage,
} from "./werewolf.formatter";
import {
  collectPlayerJids,
  isAdminOrOwner,
  parseSlotNumber,
  sendDmPayloads,
  tagOf,
} from "./werewolf.helpers";

export async function handleVote(
  context: CommandContext,
  groupJid: string,
  sender: string,
): Promise<void> {
  const session = werewolfService.getSession(groupJid);
  if (!session) {
    await context.reply("Tidak ada sesi Werewolf aktif di grup ini.");
    return;
  }

  let targetSlot = parseSlotNumber(context.args[1]);
  if (!targetSlot) {
    const mentionedRaw = context.mentionedJids[0] ?? context.quoted?.participantJid;
    if (mentionedRaw) {
      const canonicalTarget = await identityResolverService.resolveCanonicalUserJid(
        context.socket,
        groupJid,
        mentionedRaw,
      );
      const normTarget = normalizeUserJid(canonicalTarget);
      const found = session.players.find((p) => p.userJid === normTarget);
      if (found) {
        targetSlot = found.slot;
      }
    }
  }

  if (!targetSlot) {
    await context.reply("Format: *.ww vote <nomor>* atau *.ww vote @anggota*");
    return;
  }

  const voteRes = await werewolfService.castDayVote(groupJid, sender, targetSlot);
  if (voteRes.autoResolved) {
    await context.reply(formatDayResolutionMessage(voteRes.autoResolved), {
      mentions: collectPlayerJids(voteRes.autoResolved.session),
    });
    if (voteRes.autoResolved.nextNightDmPrompts.length > 0) {
      await sendDmPayloads(context, voteRes.autoResolved.nextNightDmPrompts);
    }
    return;
  }

  await context.reply(
    `${tagOf(sender)} memilih pemain #${String(voteRes.targetSlot)}. (${String(voteRes.votedCount)}/${String(voteRes.aliveCount)} suara masuk)`,
    { mentions: [sender] },
  );
}

export async function handleAdvancePhase(
  context: CommandContext,
  groupJid: string,
  sender: string,
): Promise<void> {
  const session = werewolfService.getSession(groupJid);
  if (!session) {
    await context.reply("Tidak ada sesi Werewolf aktif di grup ini.");
    return;
  }
  const admin = await isAdminOrOwner(context);
  if (!admin && session.hostJid !== normalizeUserJid(sender)) {
    await context.reply("Hanya Host atau Admin grup yang bisa memaksa lanjut fase.");
    return;
  }

  if (session.phase === "night") {
    const nightRes = await werewolfService.resolveNight(groupJid);
    await context.reply(formatNightResolutionMessage(nightRes), {
      mentions: collectPlayerJids(nightRes.session),
    });
    return;
  }

  if (session.phase === "day") {
    const dayRes = await werewolfService.resolveDayVote(groupJid);
    await context.reply(formatDayResolutionMessage(dayRes), {
      mentions: collectPlayerJids(dayRes.session),
    });
    if (dayRes.nextNightDmPrompts.length > 0) {
      await sendDmPayloads(context, dayRes.nextNightDmPrompts);
    }
    return;
  }

  await context.reply("Permainan masih di lobby. Ketik *.ww mulai* untuk memulai.");
}

export async function handleStatus(context: CommandContext, groupJid: string): Promise<void> {
  const session = werewolfService.getSession(groupJid);
  if (!session) {
    await context.reply("Belum ada sesi Werewolf di grup ini. Ketik *.ww buat*!");
    return;
  }

  await context.reply(formatStatusMessage(session), {
    mentions: collectPlayerJids(session),
  });
}

export async function handleStopSession(
  context: CommandContext,
  groupJid: string,
  sender: string,
): Promise<void> {
  const admin = await isAdminOrOwner(context);
  werewolfService.stopSession(groupJid, sender, admin);
  await context.reply("Sesi Werewolf di grup ini berhasil dihentikan.");
}
