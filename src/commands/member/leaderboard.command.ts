import type { CommandContext, CommandDefinition } from "../../types/command";
import { identityResolverService } from "../../services/identity/identityResolver.service";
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
  loader: (callerJid: string) => Promise<LeaderboardResult>,
  title: string,
  metricLabel: string,
  formatVal: BoardFormatter,
): Promise<void> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah ini hanya bisa digunakan di grup aktif.");
    return;
  }
  const canonicalSender =
    (await identityResolverService.resolveCanonicalUserJid(
      context.socket,
      context.chatJid,
      context.senderUserJid,
      context.senderAltJids,
    )) || context.senderUserJid;
  const result = await loader(canonicalSender);
  const { text, mentions } = formatLeaderboard(result, title, metricLabel, formatVal);
  await context.reply(text, { mentions });
}

const fmtNum = (unit: string): BoardFormatter => (v) => `${v.toLocaleString("id-ID")} ${unit}`;
const fmtLevel: BoardFormatter = (v) => `Lv.${v.toLocaleString("id-ID")}`;

async function executeTopDispatch(context: CommandContext): Promise<void> {
  const sub = context.args.join("").trim().toLowerCase();
  if (sub === "networth" || sub === "aset" || sub === "kekayaan") {
    return runBoard(context, (u) => leaderboardService.getTopNetWorth(context.chatJid, u), "TOP NET WORTH GRUP", "Net Worth", formatCompactRupiah);
  }
  if (sub === "rich" || sub === "sultan" || sub === "uang") {
    return runBoard(context, (u) => leaderboardService.getTopWealth(context.chatJid, u), "TOP SULTAN GRUP", "Saldo Cair", formatCompactRupiah);
  }
  if (sub === "rank" || sub === "xp") {
    return runBoard(context, (u) => leaderboardService.getTopRank(context.chatJid, u), "TOP RANK XP GRUP", "Total XP", fmtNum("XP"));
  }
  if (sub === "level" || sub === "lvl") {
    return runBoard(context, (u) => leaderboardService.getTopLevel(context.chatJid, u), "TOP LEVEL GRUP", "Level", fmtLevel);
  }
  if (sub === "point" || sub === "poin") {
    return runBoard(context, (u) => leaderboardService.getTopPoint(context.chatJid, u), "TOP POIN GAME GRUP", "Saldo Poin", fmtNum("Poin"));
  }
  if (sub === "streak" || sub === "daily") {
    return runBoard(context, (u) => leaderboardService.getTopStreak(context.chatJid, u), "TOP STREAK HARIAN GRUP", "Streak", fmtNum("Hari"));
  }
  if (sub === "menang" || sub === "win" || sub === "gamer") {
    return runBoard(context, (u) => leaderboardService.getTopGamesWon(context.chatJid, u), "TOP JUARA GAME GRUP", "Kemenangan", fmtNum("Menang"));
  }
  if (sub === "dermawan" || sub === "donatur" || sub === "sedekah") {
    return runBoard(context, (u) => leaderboardService.getTopDonated(context.chatJid, u), "TOP DERMAWAN GRUP", "Total Amal", formatCompactRupiah);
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
  { name: "topnetworth", aliases: ["topaset", "topkekayaan"], execute: (c) => runBoard(c, (u) => leaderboardService.getTopNetWorth(c.chatJid, u), "TOP NET WORTH GRUP", "Net Worth", formatCompactRupiah) },
  { name: "toprank", aliases: ["topxp"], execute: (c) => runBoard(c, (u) => leaderboardService.getTopRank(c.chatJid, u), "TOP RANK XP GRUP", "Total XP", fmtNum("XP")) },
  { name: "toppoint", execute: (c) => runBoard(c, (u) => leaderboardService.getTopPoint(c.chatJid, u), "TOP POIN GAME GRUP", "Saldo Poin", fmtNum("Poin")) },
  { name: "toprich", aliases: ["leaderboard", "lb", "topsultan", "topuang"], execute: (c) => runBoard(c, (u) => leaderboardService.getTopWealth(c.chatJid, u), "TOP SULTAN GRUP", "Saldo Cair", formatCompactRupiah) },
  { name: "toplevel", aliases: ["toplvl"], execute: (c) => runBoard(c, (u) => leaderboardService.getTopLevel(c.chatJid, u), "TOP LEVEL GRUP", "Level", fmtLevel) },
  { name: "topstreak", aliases: ["topdaily"], execute: (c) => runBoard(c, (u) => leaderboardService.getTopStreak(c.chatJid, u), "TOP STREAK HARIAN GRUP", "Streak", fmtNum("Hari")) },
  { name: "topmenang", aliases: ["topwin", "topgamer"], execute: (c) => runBoard(c, (u) => leaderboardService.getTopGamesWon(c.chatJid, u), "TOP JUARA GAME GRUP", "Kemenangan", fmtNum("Menang")) },
  { name: "topdermawan", aliases: ["topdonatur", "topsedekah"], execute: (c) => runBoard(c, (u) => leaderboardService.getTopDonated(c.chatJid, u), "TOP DERMAWAN GRUP", "Total Amal", formatCompactRupiah) },
];
