import type { CommandContext, CommandDefinition } from "../../types/command";
import { leaderboardService, type LeaderboardResult } from "../../services/member/leaderboard.service";
import { formatCompactRupiah } from "../../utils/currency";

type BoardFormatter = (value: number | bigint) => string;

function formatLeaderboard(
  result: LeaderboardResult,
  title: string,
  metricLabel: string,
  formatVal: BoardFormatter,
): { text: string; mentions: string[] } {
  const rankNote =
    result.callerPosition !== null
      ? `Posisimu: *#${String(result.callerPosition)}* di grup ini`
      : "Peringkat Teratas Grup";
  const lines: string[] = [`*[ ${title} ]*`, rankNote, ""];
  const mentions: string[] = [];

  if (result.entries.length === 0) {
    lines.push("Belum ada data di grup ini.");
    return { text: lines.join("\n"), mentions };
  }

  for (const entry of result.entries) {
    mentions.push(entry.userJid);
    lines.push(`${String(entry.position)}. @${entry.displayName} [${entry.rank}]`);
    lines.push(`   ${metricLabel}: *${formatVal(entry.value)}*`);
  }

  return { text: lines.join("\n"), mentions };
}

async function runBoard(
  context: CommandContext,
  loader: () => Promise<LeaderboardResult>,
  title: string,
  metricLabel: string,
  formatVal: BoardFormatter,
): Promise<void> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah ini hanya bisa digunakan di grup aktif.");
    return;
  }
  const result = await loader();
  const { text, mentions } = formatLeaderboard(result, title, metricLabel, formatVal);
  await context.reply(text, { mentions });
}

const fmtNum = (unit: string): BoardFormatter => (v) => `${v.toLocaleString("id-ID")} ${unit}`;
const fmtLevel: BoardFormatter = (v) => `Lv.${v.toLocaleString("id-ID")}`;

async function executeTopDispatch(context: CommandContext): Promise<void> {
  const sub = context.args.join("").trim().toLowerCase();
  if (sub === "networth" || sub === "aset" || sub === "kekayaan") {
    return runBoard(context, () => leaderboardService.getTopNetWorth(context.chatJid, context.senderUserJid), "TOP NET WORTH GRUP", "Net Worth", formatCompactRupiah);
  }
  if (sub === "rich" || sub === "sultan" || sub === "uang") {
    return runBoard(context, () => leaderboardService.getTopWealth(context.chatJid, context.senderUserJid), "TOP SULTAN GRUP", "Saldo Cair", formatCompactRupiah);
  }
  if (sub === "rank" || sub === "xp") {
    return runBoard(context, () => leaderboardService.getTopRank(context.chatJid, context.senderUserJid), "TOP RANK XP GRUP", "Total XP", fmtNum("XP"));
  }
  if (sub === "level" || sub === "lvl") {
    return runBoard(context, () => leaderboardService.getTopLevel(context.chatJid, context.senderUserJid), "TOP LEVEL GRUP", "Level", fmtLevel);
  }
  if (sub === "point" || sub === "poin") {
    return runBoard(context, () => leaderboardService.getTopPoint(context.chatJid, context.senderUserJid), "TOP POIN GAME GRUP", "Saldo Poin", fmtNum("Poin"));
  }
  if (sub === "streak" || sub === "daily") {
    return runBoard(context, () => leaderboardService.getTopStreak(context.chatJid, context.senderUserJid), "TOP STREAK HARIAN GRUP", "Streak", fmtNum("Hari"));
  }
  if (sub === "menang" || sub === "win" || sub === "gamer") {
    return runBoard(context, () => leaderboardService.getTopGamesWon(context.chatJid, context.senderUserJid), "TOP JUARA GAME GRUP", "Kemenangan", fmtNum("Menang"));
  }
  if (sub === "dermawan" || sub === "donatur" || sub === "sedekah") {
    return runBoard(context, () => leaderboardService.getTopDonated(context.chatJid, context.senderUserJid), "TOP DERMAWAN GRUP", "Total Amal", formatCompactRupiah);
  }

  await context.reply(
    [
      "*[ DAFTAR PERINGKAT GRUP ]*",
      "- .topnetworth : Total Net Worth (aset penuh)",
      "- .toprich : Saldo cair Dompet + Bank",
      "- .toprank : Total XP tertinggi",
      "- .toplevel : Level tertinggi",
      "- .toppoint : Poin terbanyak",
      "- .topdermawan : Total sedekah & donasi",
      "- .topstreak : Streak klaim harian",
      "- .topmenang : Total kemenangan game",
    ].join("\n"),
  );
}

export const leaderboardCommands: CommandDefinition[] = [
  { name: "top", execute: executeTopDispatch },
  { name: "topnetworth", aliases: ["topaset", "topkekayaan"], execute: (c) => runBoard(c, () => leaderboardService.getTopNetWorth(c.chatJid, c.senderUserJid), "TOP NET WORTH GRUP", "Net Worth", formatCompactRupiah) },
  { name: "toprank", aliases: ["topxp"], execute: (c) => runBoard(c, () => leaderboardService.getTopRank(c.chatJid, c.senderUserJid), "TOP RANK XP GRUP", "Total XP", fmtNum("XP")) },
  { name: "toppoint", execute: (c) => runBoard(c, () => leaderboardService.getTopPoint(c.chatJid, c.senderUserJid), "TOP POIN GAME GRUP", "Saldo Poin", fmtNum("Poin")) },
  { name: "toprich", aliases: ["leaderboard", "lb", "topsultan", "topuang"], execute: (c) => runBoard(c, () => leaderboardService.getTopWealth(c.chatJid, c.senderUserJid), "TOP SULTAN GRUP", "Saldo Cair", formatCompactRupiah) },
  { name: "toplevel", aliases: ["toplvl"], execute: (c) => runBoard(c, () => leaderboardService.getTopLevel(c.chatJid, c.senderUserJid), "TOP LEVEL GRUP", "Level", fmtLevel) },
  { name: "topstreak", aliases: ["topdaily"], execute: (c) => runBoard(c, () => leaderboardService.getTopStreak(c.chatJid, c.senderUserJid), "TOP STREAK HARIAN GRUP", "Streak", fmtNum("Hari")) },
  { name: "topmenang", aliases: ["topwin", "topgamer"], execute: (c) => runBoard(c, () => leaderboardService.getTopGamesWon(c.chatJid, c.senderUserJid), "TOP JUARA GAME GRUP", "Kemenangan", fmtNum("Menang")) },
  { name: "topdermawan", aliases: ["topdonatur", "topsedekah"], execute: (c) => runBoard(c, () => leaderboardService.getTopDonated(c.chatJid, c.senderUserJid), "TOP DERMAWAN GRUP", "Total Amal", formatCompactRupiah) },
];
