import { MemberTransactionAsset } from "@prisma/client";

import type {
  HallOfFameSnapshot,
  TransactionHistoryResult,
} from "../../../services/rpg/politicsClanAnalytics.service";
import { formatCompactRupiah } from "../../../utils/currency";
import { tagOf } from "./politicsContext";

function formatWibShort(date: Date): string {
  const parts = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const pick = (type: string): string => parts.find((p) => p.type === type)?.value ?? "00";
  return `${pick("day")}/${pick("month")} ${pick("hour")}:${pick("minute")}`;
}

function formatSignedAssetDelta(asset: MemberTransactionAsset, amount: bigint): string {
  const sign = amount >= 0n ? "+" : "-";
  const abs = amount >= 0n ? amount : -amount;
  if (asset === MemberTransactionAsset.MONEY || asset === MemberTransactionAsset.BANK) {
    const prefix = asset === MemberTransactionAsset.BANK ? "ATM " : "";
    return `${sign}${prefix}${formatCompactRupiah(abs)}`;
  }
  if (asset === MemberTransactionAsset.POINT) {
    return `${sign}${abs.toString()} Poin`;
  }
  if (asset === MemberTransactionAsset.LIMIT) {
    return `${sign}${abs.toString()} Limit`;
  }
  return `${sign}${abs.toString()} XP`;
}

export function formatTransactionHistoryMessage(res: TransactionHistoryResult): string {
  const lines = res.entries.map((e, idx) => {
    const timeStr = formatWibShort(e.createdAt);
    const deltaStr = formatSignedAssetDelta(e.asset, e.amount);
    return [`*${String(idx + 1)}. ${e.label}* (\`${timeStr}\`)`, `  └ ${deltaStr}`].join("\n");
  });

  return [
    `╭─〔 MUTASI ${String(res.entries.length)} TRANSAKSI 〕─╮`,
    `│ Pemilik : ${tagOf(res.userJid)}`,
    "│ Zona    : WIB (Asia/Jakarta)",
    "╰──────────────────────────╯",
    "",
    ...lines,
  ].join("\n");
}

export function formatHallOfFameMessage(
  h: HallOfFameSnapshot,
): { text: string; mentions: string[] } {
  const mentionSet = new Set<string>();
  if (h.president) mentionSet.add(h.president.presidentJid);
  if (h.richest) mentionSet.add(h.richest.userJid);
  if (h.topXp) mentionSet.add(h.topXp.userJid);
  if (h.topLevel) mentionSet.add(h.topLevel.userJid);
  if (h.topPrestige) mentionSet.add(h.topPrestige.userJid);
  if (h.topGamesWon) mentionSet.add(h.topGamesWon.userJid);
  if (h.topDonated) mentionSet.add(h.topDonated.userJid);
  if (h.topStreak) mentionSet.add(h.topStreak.userJid);

  const lines = [
    "╭─〔 HALL OF FAME GRUP 〕─╮",
    "│ Tahta Kehormatan & Legenda Grup",
    "╰────────────────────────╯",
    "",
    "*1. Presiden Grup*",
    `  └ ${h.president ? `${tagOf(h.president.presidentJid)}${h.president.viaCoup ? " [KUDETA]" : ""}` : "_Kursi Kosong (`.pemilu`)_"}`,
    "*2. Sultan Terkaya*",
    `  └ ${h.richest ? `${tagOf(h.richest.userJid)} — *${formatCompactRupiah(h.richest.totalCash)}*` : "-"}`,
    "*3. Rank Tertinggi*",
    `  └ ${h.topXp ? `${tagOf(h.topXp.userJid)} — ${h.topXp.rank} (${h.topXp.experience.toLocaleString("id-ID")} XP)` : "-"}`,
    "*4. Level Tertinggi*",
    `  └ ${h.topLevel ? `${tagOf(h.topLevel.userJid)} — *Lv.${String(h.topLevel.level)}*` : "-"}`,
    "*5. Raja Prestige*",
    `  └ ${h.topPrestige ? `${tagOf(h.topPrestige.userJid)} — *★${String(h.topPrestige.prestige)}*` : "-"}`,
    "*6. Raja Game*",
    `  └ ${h.topGamesWon ? `${tagOf(h.topGamesWon.userJid)} — ${String(h.topGamesWon.gamesWon)} menang` : "-"}`,
    "*7. Paling Dermawan*",
    `  └ ${h.topDonated ? `${tagOf(h.topDonated.userJid)} — ${formatCompactRupiah(h.topDonated.totalDonated)}` : "-"}`,
    "*8. Streak Terlama*",
    `  └ ${h.topStreak ? `${tagOf(h.topStreak.userJid)} — ${String(h.topStreak.longestStreak)} hari` : "-"}`,
    "*9. Geng Terkuat*",
    `  └ ${h.topClan ? `*${h.topClan.name}* (Lv.${String(h.topClan.level)} | ${String(h.topClan.warWins)}x War | Kas ${formatCompactRupiah(h.topClan.treasuryBalance)})` : "-"}`,
    "",
    "*Bandingkan Profil:* `.bandingkan @user`",
  ];

  return { text: lines.join("\n"), mentions: Array.from(mentionSet) };
}
