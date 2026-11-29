import type { CommandContext, CommandDefinition } from "../../types/command";
import { leaderboardService } from "../../services/member/leaderboard.service";
import type { LeaderboardResult } from "../../services/member/leaderboard.service";
import { formatCompactRupiah } from "../../utils/currency";

function formatLeaderboard(
  result: LeaderboardResult,
  title: string,
  unit: string,
  asRupiah = false,
): { text: string; mentions: string[] } {
  const cleanTitle = title.replace(/^\*───\s*\[\s*|\s*\]\s*───\*$/g, "").trim();
  const border = "─".repeat(Math.max(16, cleanTitle.length + 6));
  const lines: string[] = [
    `╭─〔 ${cleanTitle} 〕─╮`,
    ...(result.callerPosition !== null
      ? [`│ Posisimu : *#${String(result.callerPosition)}* di grup ini`]
      : [`│ Peringkat Teratas Grup`]),
    `╰${border}╯`,
    "",
  ];
  const mentions: string[] = [];

  if (result.entries.length === 0) {
    lines.push("_Belum ada data di grup ini._");
    return { text: lines.join("\n"), mentions };
  }

  for (const entry of result.entries) {
    mentions.push(entry.userJid);
    const formattedValue = asRupiah
      ? formatCompactRupiah(entry.value)
      : `${entry.value.toLocaleString("id-ID")} ${unit}`;
    lines.push(`*${String(entry.position)}.* @${entry.displayName} [${entry.rank}]`);
    lines.push(`  └ ${asRupiah ? "Total Aset" : unit} : *${formattedValue}*`);
  }

  return { text: lines.join("\n"), mentions };
}

async function executeTopRank(context: CommandContext): Promise<void> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah ini hanya bisa digunakan di grup aktif.");
    return;
  }

  const result = await leaderboardService.getTopRank(context.chatJid, context.senderUserJid);
  const { text, mentions } = formatLeaderboard(result, "*─── [ TOP RANK (XP) ] ───*", "XP");
  await context.reply(text, { mentions });
}

async function executeTopPoint(context: CommandContext): Promise<void> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah ini hanya bisa digunakan di grup aktif.");
    return;
  }

  const result = await leaderboardService.getTopPoint(context.chatJid, context.senderUserJid);
  const { text, mentions } = formatLeaderboard(result, "*─── [ TOP POIN GAME ] ───*", "Poin");
  await context.reply(text, { mentions });
}

async function executeTopWealth(context: CommandContext): Promise<void> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah ini hanya bisa digunakan di grup aktif.");
    return;
  }

  const result = await leaderboardService.getTopWealth(context.chatJid, context.senderUserJid);
  const { text, mentions } = formatLeaderboard(
    result,
    "*─── [ TOP SULTAN GRUP ] ───*",
    "Rp",
    true,
  );
  await context.reply(text, { mentions });
}

async function executeTopLevel(context: CommandContext): Promise<void> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah ini hanya bisa digunakan di grup aktif.");
    return;
  }

  const result = await leaderboardService.getTopLevel(context.chatJid, context.senderUserJid);
  const { text, mentions } = formatLeaderboard(result, "*─── [ TOP LEVEL GRUP ] ───*", "Level");
  await context.reply(text, { mentions });
}

async function executeTopStreak(context: CommandContext): Promise<void> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah ini hanya bisa digunakan di grup aktif.");
    return;
  }

  const result = await leaderboardService.getTopStreak(context.chatJid, context.senderUserJid);
  const { text, mentions } = formatLeaderboard(
    result,
    "*─── [ TOP STREAK HARIAN ] ───*",
    "Hari",
  );
  await context.reply(text, { mentions });
}

async function executeTopGamesWon(context: CommandContext): Promise<void> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah ini hanya bisa digunakan di grup aktif.");
    return;
  }

  const result = await leaderboardService.getTopGamesWon(context.chatJid, context.senderUserJid);
  const { text, mentions } = formatLeaderboard(
    result,
    "*─── [ TOP JUARA GAME ] ───*",
    "Menang",
  );
  await context.reply(text, { mentions });
}

async function executeTopDonated(context: CommandContext): Promise<void> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah ini hanya bisa digunakan di grup aktif.");
    return;
  }

  const result = await leaderboardService.getTopDonated(context.chatJid, context.senderUserJid);
  const { text, mentions } = formatLeaderboard(
    result,
    "*─── [ TOP DERMAWAN GRUP ] ───*",
    "Total Amal",
    true,
  );
  await context.reply(text, { mentions });
}

async function executeTopNetWorth(context: CommandContext): Promise<void> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah ini hanya bisa digunakan di grup aktif.");
    return;
  }

  const result = await leaderboardService.getTopNetWorth(context.chatJid, context.senderUserJid);
  const { text, mentions } = formatLeaderboard(
    result,
    "*─── [ TOP NET WORTH GRUP ] ───*",
    "Net Worth",
    true,
  );
  await context.reply(text, { mentions });
}

async function executeTopDispatch(context: CommandContext): Promise<void> {
  const sub = context.args.join("").trim().toLowerCase();
  if (sub === "networth" || sub === "aset" || sub === "kekayaan") {
    await executeTopNetWorth(context);
    return;
  }
  if (sub === "rich" || sub === "sultan" || sub === "uang") {
    await executeTopWealth(context);
    return;
  }
  if (sub === "rank" || sub === "xp") {
    await executeTopRank(context);
    return;
  }
  if (sub === "level" || sub === "lvl") {
    await executeTopLevel(context);
    return;
  }
  if (sub === "point" || sub === "poin") {
    await executeTopPoint(context);
    return;
  }
  if (sub === "streak" || sub === "daily") {
    await executeTopStreak(context);
    return;
  }
  if (sub === "menang" || sub === "win" || sub === "gamer") {
    await executeTopGamesWon(context);
    return;
  }
  if (sub === "dermawan" || sub === "donatur" || sub === "sedekah") {
    await executeTopDonated(context);
    return;
  }

  await context.reply(
    [
      "╭─〔 DAFTAR PERINGKAT GRUP 〕─╮",
      "│ Pilih salah satu papan peringkat:",
      "╰─────────────────────────────╯",
      "• *.topnetworth* / *.top networth* — Total Net Worth (aset penuh)",
      "• *.toprich* — Saldo cair Dompet + Bank",
      "• *.toprank* — Rank XP tertinggi",
      "• *.toplevel* — Level tertinggi",
      "• *.toppoint* — Poin terbanyak",
      "• *.topdermawan* — Total sedekah & donasi",
      "• *.topstreak* — Streak klaim harian",
      "• *.topmenang* — Total kemenangan game",
    ].join("\n"),
  );
}

export const leaderboardCommands: CommandDefinition[] = [
  {
    name: "top",
    execute: executeTopDispatch,
  },
  {
    name: "topnetworth",
    aliases: ["topaset", "topkekayaan"],
    execute: executeTopNetWorth,
  },
  {
    name: "toprank",
    aliases: ["topxp"],
    execute: executeTopRank,
  },
  {
    name: "toppoint",
    execute: executeTopPoint,
  },
  {
    name: "toprich",
    aliases: ["leaderboard", "lb", "topsultan", "topuang"],
    execute: executeTopWealth,
  },
  {
    name: "toplevel",
    aliases: ["toplvl"],
    execute: executeTopLevel,
  },
  {
    name: "topstreak",
    aliases: ["topdaily"],
    execute: executeTopStreak,
  },
  {
    name: "topmenang",
    aliases: ["topwin", "topgamer"],
    execute: executeTopGamesWon,
  },
  {
    name: "topdermawan",
    aliases: ["topdonatur", "topsedekah"],
    execute: executeTopDonated,
  },
];
