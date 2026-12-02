import type { SeasonArchive, TenantGroup } from "@prisma/client";

import type {
  SeasonCategory,
  SeasonHistoryEntry,
  SeasonLeaderboardEntry,
  SeasonOverview,
  SeasonResetResult,
} from "../../services/member/season/season.types";
import { formatCompactRupiah } from "../../utils/currency";
import { formatMaskedGlobalIdentity, truncateMobileLabel } from "../../utils/displayName";
import { formatNullableText } from "../../utils/format";
import { UI_DIVIDER } from "../../utils/mobileUi";

const CATEGORY_MAP: Record<string, SeasonCategory> = {
  sultan: "NET_WORTH", kaya: "NET_WORTH", networth: "NET_WORTH", aset: "NET_WORTH",
  level: "LEVEL", lvl: "LEVEL", lv: "LEVEL", xp: "EXPERIENCE", exp: "EXPERIENCE",
  boss: "BOSS_DAMAGE", wb: "BOSS_DAMAGE", menang: "GAMES_WON", win: "GAMES_WON", geng: "CLAN", clan: "CLAN",
};
const CATEGORY_LABELS: Record<SeasonCategory, string> = {
  NET_WORTH: "Sultan (Net Worth)", LEVEL: "Level Tertinggi", EXPERIENCE: "Total XP",
  BOSS_DAMAGE: "Damage Boss", GAMES_WON: "Menang Game", CLAN: "Geng Terbaik",
};
const wibDate = new Intl.DateTimeFormat("id-ID", {
  day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta",
});
function formatDurationLeft(ms: number | null): string {
  if (ms === null) return "Menunggu aktivasi Season 1";
  if (ms <= 0) return "Segera berakhir";
  const minsTotal = Math.floor(ms / 60_000);
  return `${String(Math.floor(minsTotal / 1440))} hari ${String(Math.floor((minsTotal % 1440) / 60))} jam ${String(minsTotal % 60)} menit`;
}
function formatCategoryScore(category: SeasonCategory, score: bigint): string {
  if (category === "NET_WORTH") return formatCompactRupiah(score);
  if (category === "LEVEL") return `Lv.${score.toLocaleString("id-ID")}`;
  if (category === "EXPERIENCE") return `${score.toLocaleString("id-ID")} XP`;
  if (category === "BOSS_DAMAGE") return `${score.toLocaleString("id-ID")} DMG`;
  return `${score.toLocaleString("id-ID")} ${category === "GAMES_WON" ? "Menang" : "Menang War"}`;
}
function formatEntrySubject(entry: SeasonLeaderboardEntry, mentions: string[], viewerGroupJid?: string): string {
  if (entry.category === "CLAN") return entry.displayLabel;
  if (viewerGroupJid && entry.groupJid === viewerGroupJid && entry.subjectId.includes("@")) {
    mentions.push(entry.subjectId);
    return `@${entry.subjectId.split("@")[0] ?? entry.subjectId}`;
  }
  return entry.displayLabel && !/^\d{8,}$/.test(entry.displayLabel)
    ? entry.displayLabel
    : formatMaskedGlobalIdentity(entry.subjectId);
}

export function parseTopGlobalArgs(args: readonly string[]): { category: SeasonCategory; seasonNumber?: number } | null {
  let category: SeasonCategory = "NET_WORTH";
  let seasonNumber: number | undefined;
  for (const raw of args) {
    const token = raw.trim().toLowerCase();
    if (!token) continue;
    const seasonMatch = /^s(\d+)$/.exec(token);
    if (seasonMatch?.[1]) {
      const parsed = Number.parseInt(seasonMatch[1], 10);
      if (parsed < 1) return null;
      seasonNumber = parsed;
      continue;
    }
    const mapped = CATEGORY_MAP[token];
    if (!mapped) return null;
    category = mapped;
  }
  return { category, seasonNumber };
}

export function formatTopGlobalUsage(): string {
  return [
    "*[ PANDUAN TOP GLOBAL ]*",
    "Format: .topglobal [kategori] [s<angka>]",
    "Kategori: sultan, level, xp, boss, menang, geng",
    "Contoh: .topglobal level | .topglobal sultan s1",
  ].join("\n");
}

export function formatSeasonOverview(
  overview: SeasonOverview,
  group?: Pick<TenantGroup, "name" | "excludedFromGlobal">,
): string {
  const globalText = group ? (group.excludedFromGlobal ? "Non-Global (dikecualikan)" : "Aktif di Top Global") : "-";
  return [
    "*[ INFO SEASON ]*",
    UI_DIVIDER,
    `• Season aktif: *${overview.seasonName}* (Ke-${String(overview.currentSeasonNumber)})`,
    `• Mulai: ${wibDate.format(overview.startedAt)} WIB`,
    `• Berakhir: ${overview.endsAt ? `${wibDate.format(overview.endsAt)} WIB` : "Belum dijadwalkan"}`,
    `• Sisa waktu: *${formatDurationLeft(overview.remainingMs)}*`,
    `• Durasi standar: ${String(overview.durationDays)} hari (Auto-reset: ${overview.autoResetEnabled ? "Aktif" : "Nonaktif"})`,
    ...(group ? [`• Grup ini (${formatNullableText(group.name)}): ${globalText}`] : []),
    UI_DIVIDER,
    "Klasemen: .topglobal [sultan · level · xp · boss · menang · geng]",
    "Arsip juara: .seasonhistory",
  ].join("\n");
}

export function formatTopGlobal(
  entries: readonly SeasonLeaderboardEntry[],
  category: SeasonCategory,
  seasonNumber: number,
  viewerGroupJid?: string,
): { text: string; mentions: string[] } {
  const header = `*[ TOP GLOBAL SEASON ${String(seasonNumber)}: ${CATEGORY_LABELS[category].toUpperCase()} ]*\n${UI_DIVIDER}`;
  if (entries.length === 0) return { text: `${header}\nBelum ada peserta yang memenuhi syarat pada kategori ini.`, mentions: [] };
  const mentions: string[] = [];
  const rows = entries.map((entry) => {
    const isSameGroup = Boolean(viewerGroupJid && entry.groupJid === viewerGroupJid);
    const origin =
      !isSameGroup && entry.groupName ? ` [${truncateMobileLabel(entry.groupName, 20)}]` : "";
    return `• *#${String(entry.rank)}* ${formatEntrySubject(entry, mentions, viewerGroupJid)}${origin} · *${formatCategoryScore(category, entry.score)}*`;
  });
  return { text: [header, rows.join("\n\n"), UI_DIVIDER, "Gunakan .topglobal [sultan · level · xp · boss · menang · geng] [s1]."].join("\n"), mentions };
}

export function formatSeasonHistoryList(archives: readonly SeasonArchive[]): string {
  if (archives.length === 0) return "*[ ARSIP SEASON ]*\nBelum ada arsip Season yang tersimpan.";
  const lines = archives.map((a) => `- Season ${String(a.seasonNumber)} (${a.seasonName}) | Selesai ${wibDate.format(a.endedAt)} WIB | Grup: ${String(a.totalGroups)} | Peserta: ${String(a.totalPlayers)}`);
  return ["*[ ARSIP SEASON ]*", ...lines, "", "Ketik .seasonhistory <nomor> untuk detail juara."].join("\n");
}

export function formatSeasonHistoryDetail(entry: SeasonHistoryEntry, viewerGroupJid?: string): { text: string; mentions: string[] } {
  const { archive, snapshots } = entry;
  const mentions: string[] = [];
  const topLines = snapshots.filter((s) => s.scope === "GLOBAL" && s.rank === 1).map(
    (s) => `- ${CATEGORY_LABELS[s.category]}: ${formatEntrySubject(s, mentions, viewerGroupJid)} (*${formatCategoryScore(s.category, s.score)}*)`,
  );
  return {
    text: [
      `*[ ARSIP SEASON ${String(archive.seasonNumber)}: ${archive.seasonName.toUpperCase()} ]*`,
      `Periode: ${wibDate.format(archive.startedAt)} - ${wibDate.format(archive.endedAt)} WIB`,
      `Total grup: ${String(archive.totalGroups)} | Total peserta: ${String(archive.totalPlayers)}`,
      "",
      ...(topLines.length > 0 ? ["*Juara #1 Global:*", ...topLines] : ["Tidak ada juara Global tercatat."]),
    ].join("\n"),
    mentions,
  };
}

export function formatSeasonResetConfirmPrompt(currentSeasonNumber: number): string {
  return [
    "*[ KONFIRMASI RESET SEASON ]*",
    `Kamu akan menutup Season ${String(currentSeasonNumber)} dan memulai Season ${String(currentSeasonNumber + 1)}.`,
    "Ketik *.season reset confirm* untuk lanjut ke Season berikutnya.",
    "Atau ketik *.season reset beta* untuk mengulang bersih ke Season 1 dari awal (tanpa arsip/badge/limit/carryover beta).",
  ].join("\n");
}

export function formatSeasonResetResult(result: SeasonResetResult): string {
  const mode = result.betaRestart
    ? `Restart Beta Bersih: kembali ke ${result.season.seasonName} dari nol (limit=100, tanpa arsip, tanpa badge, dan tanpa carryover beta).`
    : result.archived
      ? `Arsip Season ${String(result.previousSeasonNumber)} tersimpan.`
      : "Masa Pre-Season (Season 0) ditutup tanpa arsip.";
  return [
    "*[ RESET SEASON BERHASIL ]*",
    `Season baru: *${result.season.seasonName}*`,
    `Status arsip: ${mode}`,
    `Profil direset: ${String(result.profilesReset)} | Grup: ${String(result.groupsReset)} | Geng: ${String(result.clansReset)}`,
    `Berakhir: ${result.season.endsAt ? `${wibDate.format(result.season.endsAt)} WIB` : "-"}`,
  ].join("\n");
}

export function formatSetGlobalGroupResult(tenant: TenantGroup): string {
  const status = tenant.excludedFromGlobal
    ? "NONAKTIF (Grup dikecualikan dari Top Global; .maxakun diizinkan)"
    : "AKTIF (Grup ikut berkompetisi di Top Global)";
  return [
    "*[ STATUS TOP GLOBAL GRUP ]*",
    `Grup: ${formatNullableText(tenant.name)} (${tenant.tenantCode})`,
    `Status: *${status}*`,
  ].join("\n");
}
