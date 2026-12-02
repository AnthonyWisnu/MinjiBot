import { groupToolsService } from "../../../services/group/groupTools.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  ensureActiveGroup,
  isAdminOrOwner,
  resolveCanonicalSender,
  tag,
} from "./groupToolsContext";

function renderVoteSummary(topic: string, upvoters: Set<string>, downvoters: Set<string>): {
  text: string;
  mentions: string[];
} {
  const upList = [...upvoters];
  const downList = [...downvoters];
  const total = upList.length + downList.length;
  const upPct = total > 0 ? Math.round((upList.length / total) * 100) : 0;
  const downPct = total > 0 ? 100 - upPct : 0;

  return {
    text: [
      "*VOTING GRUP*",
      "",
      `Topik: *${topic}*`,
      "",
      `- SETUJU (.upvote): *${String(upList.length)}* (${String(upPct)}%)`,
      `- TIDAK SETUJU (.devote): *${String(downList.length)}* (${String(downPct)}%)`,
      `- Total Suara: ${String(total)}`,
    ].join("\n"),
    mentions: [...upList, ...downList],
  };
}

async function handleStartVote(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const senderJid = await resolveCanonicalSender(context);
    const session = await groupToolsService.startVotePersisted(
      context.chatJid,
      senderJid,
      context.argsText,
    );
    await context.reply(
      [
        "*VOTING DIBUKA*",
        "",
        `Topik: *${session.topic}*`,
        `Oleh: ${tag(session.createdBy)}`,
        "",
        "Ketik *.upvote* (Setuju) atau *.devote* (Tidak Setuju).",
        "Cek hasil: *.cekvote* | Tutup: *.hapusvote*",
      ].join("\n"),
      { mentions: [session.createdBy] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memulai voting."));
  }
}

async function handleCastVote(context: CommandContext, choice: "up" | "down"): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const senderJid = await resolveCanonicalSender(context);
    const session = await groupToolsService.castVotePersisted(context.chatJid, senderJid, choice);
    const summary = renderVoteSummary(session.topic, session.upvoters, session.downvoters);
    await context.reply(summary.text, { mentions: summary.mentions });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mencatat suara voting."));
  }
}

async function handleCheckVote(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const session = await groupToolsService.getVotePersisted(context.chatJid);
    const summary = renderVoteSummary(session.topic, session.upvoters, session.downvoters);
    await context.reply(summary.text, { mentions: summary.mentions });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengecek hasil voting."));
  }
}

async function handleDeleteVote(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const senderJid = await resolveCanonicalSender(context);
    const privileged = await isAdminOrOwner(context);
    const closed = await groupToolsService.deleteVotePersisted(
      context.chatJid,
      senderJid,
      privileged,
    );
    const summary = renderVoteSummary(closed.topic, closed.upvoters, closed.downvoters);
    await context.reply(`${summary.text}\n\n_Sesi voting telah ditutup._`, {
      mentions: summary.mentions,
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menutup voting."));
  }
}

async function handleNativePoll(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;

  const parts = context.argsText
    .split("|")
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  if (parts.length < 3 || parts.length > 11) {
    await context.reply(
      "Format salah.\nGunakan: .poll <pertanyaan>|<opsi 1>|<opsi 2>|[opsi 3...]\nMinimal 2 opsi, maksimal 10 opsi.\nContoh: .poll Makan siang apa?|Nasi Goreng|Bakso|Mie Ayam",
    );
    return;
  }

  const question = parts[0] ?? "Polling Grup";
  const options = parts.slice(1);

  try {
    await context.socket.sendMessage(
      context.chatJid,
      {
        poll: {
          name: question,
          values: options,
          selectableCount: 1,
        },
      },
      { quoted: context.message },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membuat polling WhatsApp."));
  }
}

export const votingAndPollCommands: CommandDefinition[] = [
  { name: "mulaivote", execute: handleStartVote },
  { name: "upvote", execute: (ctx) => handleCastVote(ctx, "up") },
  { name: "devote", execute: (ctx) => handleCastVote(ctx, "down") },
  { name: "cekvote", execute: handleCheckVote },
  { name: "hapusvote", execute: handleDeleteVote },
  { name: "poll", execute: handleNativePoll },
];
