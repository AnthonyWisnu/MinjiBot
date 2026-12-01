import {
  HISTORY_DEFAULT_LIMIT,
  HISTORY_MAX_LIMIT,
  politicsClanAnalyticsService,
} from "../../../services/rpg/politicsClanAnalytics.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  formatHallOfFameMessage,
  formatTransactionHistoryMessage,
} from "./ledgerAndFame.formatter";
import { ensureActiveGroup, resolveSender } from "./politicsContext";

async function handleRiwayat(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const senderJid = await resolveSender(context);

  let limit = HISTORY_DEFAULT_LIMIT;
  if (context.args[0]) {
    const parsed = Number.parseInt(context.args[0], 10);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > HISTORY_MAX_LIMIT) {
      await context.reply(
        `Jumlah baris mutasi harus antara 1 sampai ${String(HISTORY_MAX_LIMIT)}. Contoh: *.riwayat 15*`,
      );
      return;
    }
    limit = parsed;
  }

  try {
    const res = await politicsClanAnalyticsService.getTransactionHistory(
      context.chatJid,
      senderJid,
      limit,
    );
    if (res.entries.length === 0) {
      await context.reply("Belum ada riwayat transaksi yang tercatat untuk akunmu di grup ini.");
      return;
    }

    await context.reply(formatTransactionHistoryMessage(res), { mentions: [res.userJid] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memuat riwayat transaksi."));
  }
}

async function handleHallOfFame(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;

  try {
    const h = await politicsClanAnalyticsService.getHallOfFame(context.chatJid);
    const { text, mentions } = formatHallOfFameMessage(h);
    await context.socket.sendMessage(
      context.chatJid,
      { text, mentions },
      { quoted: context.message },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memuat Hall of Fame grup."));
  }
}

export const ledgerAndFameCommands: CommandDefinition[] = [
  {
    name: "riwayat",
    aliases: ["mutasi", "histori", "ledger"],
    execute: handleRiwayat,
  },
  {
    name: "halloffame",
    aliases: ["hof", "kehormatan", "legenda"],
    execute: handleHallOfFame,
  },
];
