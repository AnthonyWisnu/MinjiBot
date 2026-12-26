import { undercoverService } from "../../../services/game/undercover.service";
import { identityResolverService } from "../../../services/identity/identityResolver.service";
import type { CommandContext } from "../../../types/command";
import { normalizeUserJid } from "../../../utils/jid";
import { uiBoldField, uiHeader } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { isAdminOrOwner, resolveSender, tagOf } from "./sambungUndercover.helpers";
import {
  buildUndercoverGuide,
  formatUndercoverPhaseLabel,
  formatUndercoverResolution,
  formatUndercoverRoster,
} from "./undercover.formatter";
import {
  handleUndercoverCreate,
  handleUndercoverJoin,
  handleUndercoverLeave,
  handleUndercoverStart,
} from "./undercoverLobby";

async function handleUndercoverVote(
  context: CommandContext,
  groupJid: string,
  sender: string,
): Promise<void> {
  const session = undercoverService.getSession(groupJid);
  if (!session) {
    await context.reply("Tidak ada sesi Undercover aktif di grup ini.");
    return;
  }

  let slot = Number.parseInt((context.args[1] ?? "").replace(/^#/, ""), 10);
  if (Number.isNaN(slot)) {
    const raw = context.mentionedJids[0] ?? context.quoted?.participantJid;
    if (raw) {
      const canon = await identityResolverService.resolveCanonicalUserJid(
        context.socket,
        groupJid,
        raw,
      );
      const found = session.players.find((p) => p.userJid === normalizeUserJid(canon));
      if (found) slot = found.slot;
    }
  }

  if (!Number.isInteger(slot) || slot < 1) {
    await context.reply("Format: *.uc vote <nomor>* atau *.uc vote @anggota*");
    return;
  }

  const res = await undercoverService.castVote(groupJid, sender, slot);
  if (res.autoResolved) {
    await context.reply(formatUndercoverResolution(res.autoResolved), {
      mentions: res.autoResolved.session.players.map((p) => p.userJid),
    });
    return;
  }

  await context.reply(
    `${tagOf(sender)} memilih pemain #${String(res.targetSlot)} (${String(res.votedCount)}/${String(res.aliveCount)} suara).`,
    { mentions: [sender] },
  );
}

async function handleUndercoverAdvance(
  context: CommandContext,
  groupJid: string,
  sender: string,
): Promise<void> {
  const session = undercoverService.getSession(groupJid);
  if (!session) {
    await context.reply("Tidak ada sesi Undercover aktif.");
    return;
  }
  const admin = await isAdminOrOwner(context);
  if (!admin && session.hostJid !== normalizeUserJid(sender)) {
    await context.reply("Hanya Host atau Admin yang bisa memaksa hitung suara.");
    return;
  }
  const res = await undercoverService.resolveVotes(groupJid);
  await context.reply(formatUndercoverResolution(res), {
    mentions: res.session.players.map((p) => p.userJid),
  });
}

async function handleUndercoverStatus(context: CommandContext, groupJid: string): Promise<void> {
  const session = undercoverService.getSession(groupJid);
  if (!session) {
    await context.reply("Belum ada sesi Undercover aktif. Ketik *.uc buat*!");
    return;
  }
  await context.reply(
    [
      uiHeader(`STATUS UNDERCOVER (RONDE ${String(session.roundNumber)})`),
      uiBoldField("Fase", formatUndercoverPhaseLabel(session.phase)),
      "",
      formatUndercoverRoster(session),
    ].join("\n"),
    { mentions: session.players.map((p) => p.userJid) },
  );
}

export async function handleUndercover(context: CommandContext): Promise<void> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Game Undercover hanya bisa dimainkan di grup aktif.");
    return;
  }

  try {
    const sub = (context.args[0] ?? "").trim().toLowerCase();
    const groupJid = context.chatJid;

    if (!sub || sub === "help") {
      await context.reply(buildUndercoverGuide());
      return;
    }

    const sender = await resolveSender(context);

    if (sub === "buat" || sub === "create") {
      await handleUndercoverCreate(context, groupJid, sender);
      return;
    }
    if (sub === "join" || sub === "gabung") {
      await handleUndercoverJoin(context, groupJid, sender);
      return;
    }
    if (sub === "keluar" || sub === "leave") {
      await handleUndercoverLeave(context, groupJid, sender);
      return;
    }
    if (sub === "mulai" || sub === "start") {
      await handleUndercoverStart(context, groupJid, sender);
      return;
    }
    if (sub === "vote") {
      await handleUndercoverVote(context, groupJid, sender);
      return;
    }
    if (sub === "lanjut" || sub === "hitung") {
      await handleUndercoverAdvance(context, groupJid, sender);
      return;
    }
    if (sub === "status") {
      await handleUndercoverStatus(context, groupJid);
      return;
    }
    if (sub === "stop" || sub === "batal") {
      const admin = await isAdminOrOwner(context);
      undercoverService.stopSession(groupJid, sender, admin);
      await context.reply("Sesi Undercover berhasil dihentikan.");
      return;
    }

    await context.reply("Sub-perintah tidak dikenal. Ketik *.uc* untuk panduan.");
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses perintah Undercover."));
  }
}
