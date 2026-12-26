import { groupToolsService } from "../../../services/group/groupTools.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { uiBoldField, uiBullet, uiField, uiHeader, uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  ensureActiveGroup,
  isAdminOrOwner,
  resolveCanonicalSender,
  tag,
} from "./groupToolsContext";

function renderVoteSummary(topic: string, upvoters: Set<string>, downvoters: Set<string>): string {
  const upCount = upvoters.size;
  const downCount = downvoters.size;
  const total = upCount + downCount;
  const upPct = total > 0 ? Math.round((upCount / total) * 100) : 0;
  const downPct = total > 0 ? 100 - upPct : 0;

  return [
    uiHeader("VOTING GRUP"),
    uiBoldField("Topik", topic),
    "",
    uiBullet(`Setuju (*.upvote*): *${String(upCount)}* (${String(upPct)}%)`),
    uiBullet(`Tidak Setuju (*.devote*): *${String(downCount)}* (${String(downPct)}%)`),
    uiBullet(`Total Suara: ${String(total)}`),
  ].join("\n");
}

async function handleStartVote(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    if (!context.argsText.trim() && context.commandName.toLowerCase() === "vote") {
      try {
        const active = await groupToolsService.getVotePersisted(context.chatJid);
        await context.reply(
          `${renderVoteSummary(active.topic, active.upvoters, active.downvoters)}\n\nKetik *.upvote* (Setuju) atau *.devote* (Tidak Setuju).`,
        );
        return;
      } catch {
        // Tidak ada sesi aktif; lanjut ke pesan bantuan format mulai vote
      }
    }
    const senderJid = await resolveCanonicalSender(context);
    const session = await groupToolsService.startVotePersisted(
      context.chatJid,
      senderJid,
      context.argsText,
    );
    await context.reply(
      [
        uiHeader("VOTING DIBUKA"),
        uiBoldField("Topik", session.topic),
        uiField("Oleh", tag(session.createdBy)),
        "",
        "Ketik *.upvote* (Setuju) atau *.devote* (Tidak Setuju).",
        "Cek hasil: *.cekvote* · Tutup: *.hapusvote*",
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
    await context.reply(renderVoteSummary(session.topic, session.upvoters, session.downvoters));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mencatat suara voting."));
  }
}

async function handleCheckVote(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const session = await groupToolsService.getVotePersisted(context.chatJid);
    await context.reply(renderVoteSummary(session.topic, session.upvoters, session.downvoters));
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
    const summaryText = renderVoteSummary(closed.topic, closed.upvoters, closed.downvoters);
    await context.reply(`${summaryText}\n\n_Sesi voting telah ditutup._`);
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
      uiUsage(
        "POLLING WHATSAPP",
        ".poll <pertanyaan>|<opsi 1>|<opsi 2>|[opsi 3...]",
        [".poll Makan siang apa?|Nasi Goreng|Bakso|Mie Ayam"],
        "Minimal 2 opsi, maksimal 10 opsi.",
      ),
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
  { name: "mulaivote", aliases: ["vote"], execute: handleStartVote },
  { name: "upvote", execute: (ctx) => handleCastVote(ctx, "up") },
  { name: "devote", execute: (ctx) => handleCastVote(ctx, "down") },
  { name: "cekvote", execute: handleCheckVote },
  { name: "hapusvote", execute: handleDeleteVote },
  { name: "poll", execute: handleNativePoll },
];
