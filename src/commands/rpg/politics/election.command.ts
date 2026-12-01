import { politicsClanAnalyticsService } from "../../../services/rpg/politicsClanAnalytics.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { sendEventBannerOrReply } from "../../../utils/eventBannerSender";
import { isBotUserJid } from "../../../utils/jid";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  buildAutoFinalizedBanner,
  buildElectionFinalizedBanner,
  formatActiveElectionMessage,
  formatCandidateRegisteredMessage,
  formatPresidentServingMessage,
  formatVoteCastMessage,
} from "./election.formatter";
import {
  ensureActiveGroup,
  isPrivilegedElectionRole,
  resolveSender,
  resolveTargetMember,
} from "./politicsContext";

async function handlePemilu(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const senderJid = await resolveSender(context);
  const sub = (context.args[0] ?? "").trim().toLowerCase();

  try {
    if (sub === "tutup" || sub === "lantik" || sub === "close" || sub === "selesai") {
      const fin = await politicsClanAnalyticsService.finalizeElection(
        context.chatJid,
        isPrivilegedElectionRole(context),
        new Date(),
        context.role === "SUPER_OWNER",
      );
      if (!fin.winnerJid) {
        await context.reply(
          "Pemilu ditutup tanpa pemenang karena tidak ada kandidat yang mendaftar. Ketik *.pemilu* lagi untuk membuka pemilihan baru.",
        );
        return;
      }
      await sendEventBannerOrReply(context, buildElectionFinalizedBanner(fin, fin.winnerJid));
      return;
    }

    const res = await politicsClanAnalyticsService.inspectOrStartElection(context.chatJid, senderJid);
    if (res.mode === "president_serving" && res.president) {
      await context.reply(
        formatPresidentServingMessage(res.president.presidentJid, res.remainingMs),
        { mentions: [res.president.presidentJid] },
      );
      return;
    }

    if (res.mode === "auto_finalized") {
      if (!res.winnerJid) {
        await context.reply(
          "Waktu Pemilu telah habis namun tidak ada calon yang mendaftar. Ketik *.pemilu* lagi untuk membuka Pemilu baru.",
        );
        return;
      }
      await sendEventBannerOrReply(context, buildAutoFinalizedBanner(res, res.winnerJid));
      return;
    }

    const { text, mentions } = formatActiveElectionMessage(res);
    await context.socket.sendMessage(
      context.chatJid,
      { text, mentions },
      { quoted: context.message },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses Pemilu Grup."));
  }
}

async function handleDaftarCalon(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const senderJid = await resolveSender(context);

  try {
    const res = await politicsClanAnalyticsService.registerCandidate(
      context.chatJid,
      senderJid,
      context.argsText,
    );
    await context.reply(formatCandidateRegisteredMessage(res), { mentions: [res.candidateJid] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mendaftar sebagai calon Presiden."));
  }
}

async function handleCoblos(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const senderJid = await resolveSender(context);

  let target: string | number | null = null;
  const firstArg = (context.args[0] ?? "").trim();
  if (context.mentionedJids.length === 0 && !context.quoted && /^[1-8]$/.test(firstArg)) {
    target = Number.parseInt(firstArg, 10);
  } else {
    const resolved = await resolveTargetMember(context);
    if (resolved) {
      if (isBotUserJid(context.socket, context.mentionedJids[0], resolved)) {
        await context.reply("Minji netral sebagai KPU Grup! Pilih calon dari member manusia ya.");
        return;
      }
      target = resolved;
    }
  }

  if (target === null) {
    await context.reply(
      "Format: *.coblos @calon* atau *.coblos <nomor_urut>*\nCek daftar calon di *.pemilu*.",
    );
    return;
  }

  try {
    const res = await politicsClanAnalyticsService.castVote(context.chatJid, senderJid, target);
    await context.reply(formatVoteCastMessage(res), {
      mentions: [res.voterJid, res.candidateJid],
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mencatat suara Pemilu."));
  }
}

export const electionCommands: CommandDefinition[] = [
  {
    name: "pemilu",
    aliases: ["pilpres", "pemilugrup"],
    execute: handlePemilu,
  },
  {
    name: "daftarcalon",
    aliases: ["capres", "nyalon"],
    execute: handleDaftarCalon,
  },
  {
    name: "coblos",
    aliases: ["votecapres", "pilihpresiden"],
    execute: handleCoblos,
  },
];
