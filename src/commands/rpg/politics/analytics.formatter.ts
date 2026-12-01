import type {
  ComparePlayersResult,
  PlayerStatisticsResult,
  TargetRankResult,
} from "../../../services/rpg/politicsClanAnalytics.service";
import { formatCompactRupiah } from "../../../utils/currency";
import { tagOf } from "./politicsContext";

export function renderProgressBar(percent: number): string {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const filled = Math.round(clamped / 10);
  return `[${"#".repeat(filled)}${"-".repeat(10 - filled)}] ${String(clamped)}%`;
}

export function formatComparePlayersMessage(res: ComparePlayersResult): string {
  const L = res.left;
  const R = res.right;
  const verdict = res.overallWinnerJid
    ? `Dominasi: ${tagOf(res.overallWinnerJid)} (*${String(res.leftWins)} - ${String(res.rightWins)}*, seri ${String(res.ties)})`
    : `Hasil Seimbang! (*${String(res.leftWins)} - ${String(res.rightWins)}*, seri ${String(res.ties)})`;

  return [
    "╭─〔 HEAD-TO-HEAD PEMAIN 〕─╮",
    `│ ${tagOf(L.userJid)}  VS  ${tagOf(R.userJid)}`,
    `│ ${verdict}`,
    "╰──────────────────────────╯",
    "",
    "*Perbandingan Utama:*",
    `  ├ Level    : Lv.${String(L.level)} vs Lv.${String(R.level)}`,
    `  ├ Rank     : ${L.rank} vs ${R.rank}`,
    `  ├ XP       : ${L.experience.toLocaleString("id-ID")} vs ${R.experience.toLocaleString("id-ID")}`,
    `  ├ Total Kas: ${formatCompactRupiah(L.totalCash)} vs ${formatCompactRupiah(R.totalCash)}`,
    `  ├ Power    : ${L.combatPower.toLocaleString("id-ID")} vs ${R.combatPower.toLocaleString("id-ID")}`,
    `  └ Prestige : ★${String(L.prestige)} vs ★${String(R.prestige)}`,
    "",
    "*Aktivitas & Aset:*",
    `  ├ Menang   : ${String(L.gamesWon)} (${String(L.winRatePercent)}%) vs ${String(R.gamesWon)} (${String(R.winRatePercent)}%)`,
    `  ├ Dermawan : ${formatCompactRupiah(L.totalDonated)} vs ${formatCompactRupiah(R.totalDonated)}`,
    `  ├ Streak   : ${String(L.longestStreak)}h vs ${String(R.longestStreak)}h`,
    `  ├ Properti : ${String(L.propertyCount)} vs ${String(R.propertyCount)} unit`,
    `  ├ Karir    : ${L.careerTitle} | ${R.careerTitle}`,
    `  └ Geng     : ${L.clanName ?? "-"} vs ${R.clanName ?? "-"}`,
  ].join("\n");
}

export function formatTargetRankMessage(res: TargetRankResult): string {
  const levelReadyNote =
    res.reachableLevel > res.currentLevel
      ? [`*SIAP NAIK!* Ketik \`.levelup\` -> *Lv.${String(res.reachableLevel)}*`, ""]
      : [];

  const milestoneLines =
    res.upcomingMilestones.length > 0
      ? [
          "",
          "*Target Unlock Level Berikutnya:*",
          ...res.upcomingMilestones.map((m, idx) => {
            const branch = idx === res.upcomingMilestones.length - 1 ? "└" : "├";
            return `  ${branch} Lv.${String(m.requiredLevel)} (+${String(m.levelsAway)} lv) — ${m.label}`;
          }),
        ]
      : ["", "_Semua milestone level utama sudah terbuka!_"];

  return [
    "╭─〔 TARGET RANK & LEVEL 〕─╮",
    `│ Pemain : ${tagOf(res.userJid)}`,
    `│ Level  : *Lv.${String(res.currentLevel)}* (${res.experience.toLocaleString("id-ID")} XP)`,
    `│ Rank   : *${res.currentRank}* -> ${res.nextRank ? `*${res.nextRank}*` : "*MAX*"}`,
    "╰──────────────────────────╯",
    "",
    ...levelReadyNote,
    "*Progres Level:*",
    `  ├ ${renderProgressBar(res.levelProgressPercent)}`,
    `  └ Kurang *${res.xpToNextLevel.toLocaleString("id-ID")} XP* ke Lv.${String(res.currentLevel + 1)}`,
    "",
    "*Progres Rank:*",
    `  ├ ${renderProgressBar(res.rankProgressPercent)}`,
    `  └ ${res.nextRank ? `Kurang *${res.xpToNextRank.toLocaleString("id-ID")} XP* ke ${res.nextRank}` : "Tier tertinggi tercapai!"}`,
    "",
    "*Estimasi Aksi Menuju Target:*",
    `  ├ \`.kuis\` (~80 XP)       : ~${String(res.estimatedKuisRuns)}x`,
    `  ├ \`.kerja\` (~55 XP)      : ~${String(res.estimatedKerjaRuns)}x`,
    `  └ \`.serangboss\` (~350 XP): ~${String(res.estimatedBossRuns)}x`,
    ...milestoneLines,
  ].join("\n");
}

export function formatPlayerStatisticsMessage(s: PlayerStatisticsResult): string {
  return [
    "╭─〔 STATISTIK LENGKAP 〕─╮",
    `│ Pemain : ${tagOf(s.userJid)}${s.customTitle ? ` [${s.customTitle}]` : ""}`,
    `│ Tier   : *${s.rank}* | Lv.${String(s.level)} (★${String(s.prestige)})`,
    `│ Rank   : Kaya #${String(s.wealthRank)} | XP #${String(s.xpRank)} | Lv #${String(s.levelRank)}`,
    `│ Tempur : Power *${s.combatPower.toLocaleString("id-ID")}* | HP ${String(s.hp)}/100`,
    `│ Skill  : SP Bebas ${String(s.unspentSkillPoints)}/${String(s.totalSkillPoints)}`,
    "╰────────────────────────╯",
    "",
    "*Keuangan & Saldo:*",
    `  ├ Total Kas : *${formatCompactRupiah(s.totalCash)}*`,
    `  ├ Dompet/ATM: ${formatCompactRupiah(s.wallet)} / ${formatCompactRupiah(s.bank)}`,
    `  ├ Total Cuan: ${formatCompactRupiah(s.totalMoneyEarned)}`,
    `  ├ Donasi    : ${formatCompactRupiah(s.totalDonated)}`,
    `  └ Poin/Limit: ${s.pointsBalance.toLocaleString("id-ID")} P | ${s.limitBalance.toLocaleString("id-ID")} L`,
    "",
    "*Aktivitas & Karir:*",
    `  ├ Game    : ${String(s.gamesWon)}/${String(s.gamesPlayed)} (${String(s.winRatePercent)}% WR)`,
    `  ├ Streak  : ${String(s.currentStreak)}h (Rekor ${String(s.longestStreak)}h)`,
    `  ├ Chat    : ${s.messageCount.toLocaleString("id-ID")}x pesan`,
    `  ├ Koleksi : ${String(s.propertyUnits)} Prop | ${String(s.uniqueCards)} Kartu | ${String(s.achievementsCount)} Lencana`,
    `  ├ Karir   : ${s.careerLabel}`,
    `  ├ Startup : ${s.startupLabel}`,
    `  └ Geng    : ${s.clanLabel}`,
  ].join("\n");
}
