import type {
  ComparePlayersResult,
  PlayerStatisticsResult,
  TargetRankResult,
} from "../../../services/rpg/politicsClanAnalytics.service";
import { formatCompactRupiah } from "../../../utils/currency";
import { uiBar, uiBullet, uiField, uiHeader, uiQuickNav, uiSection } from "../../../utils/mobileUi";
import { tagOf } from "./politicsContext";

export function renderProgressBar(percent: number): string {
  return uiBar(percent, 100);
}

export function formatComparePlayersMessage(res: ComparePlayersResult): string {
  const L = res.left;
  const R = res.right;
  const verdict = res.overallWinnerJid
    ? `Dominasi: ${tagOf(res.overallWinnerJid)} (*${String(res.leftWins)} - ${String(res.rightWins)}*, seri ${String(res.ties)})`
    : `Hasil Seimbang (*${String(res.leftWins)} - ${String(res.rightWins)}*, seri ${String(res.ties)})`;

  return [
    uiHeader("HEAD-TO-HEAD PEMAIN"),
    `${tagOf(L.userJid)} VS ${tagOf(R.userJid)}`,
    verdict,
    "",
    uiSection("Perbandingan Utama"),
    uiBullet(`Level: Lv.${String(L.level)} vs Lv.${String(R.level)}`),
    uiBullet(`Rank: ${L.rank} vs ${R.rank}`),
    uiBullet(`XP: ${L.experience.toLocaleString("id-ID")} vs ${R.experience.toLocaleString("id-ID")}`),
    uiBullet(`Total Kas: ${formatCompactRupiah(L.totalCash)} vs ${formatCompactRupiah(R.totalCash)}`),
    uiBullet(`Power: ${L.combatPower.toLocaleString("id-ID")} vs ${R.combatPower.toLocaleString("id-ID")}`),
    uiBullet(`Prestige: Bintang ${String(L.prestige)} vs Bintang ${String(R.prestige)}`),
    "",
    uiSection("Aktivitas & Aset"),
    uiBullet(`Menang: ${String(L.gamesWon)} (${String(L.winRatePercent)}%) vs ${String(R.gamesWon)} (${String(R.winRatePercent)}%)`),
    uiBullet(`Dermawan: ${formatCompactRupiah(L.totalDonated)} vs ${formatCompactRupiah(R.totalDonated)}`),
    uiBullet(`Streak: ${String(L.longestStreak)}h vs ${String(R.longestStreak)}h`),
    uiBullet(`Properti: ${String(L.propertyCount)} vs ${String(R.propertyCount)} unit`),
    uiBullet(`Karir: ${L.careerTitle} vs ${R.careerTitle}`),
    uiBullet(`Geng: ${L.clanName ?? "-"} vs ${R.clanName ?? "-"}`),
  ].join("\n");
}

export function formatTargetRankMessage(res: TargetRankResult): string {
  const levelReadyNote =
    res.reachableLevel > res.currentLevel
      ? [`*SIAP NAIK!* Ketik .levelup -> *Lv.${String(res.reachableLevel)}*`, ""]
      : [];

  const milestoneLines =
    res.upcomingMilestones.length > 0
      ? [
          "",
          uiSection("Target Unlock Level Berikutnya"),
          ...res.upcomingMilestones.map((m) =>
            uiBullet(`Lv.${String(m.requiredLevel)} (+${String(m.levelsAway)} lv): ${m.label}`),
          ),
        ]
      : ["", "_Semua milestone level utama sudah terbuka._"];

  return [
    uiHeader("TARGET RANK & LEVEL"),
    uiField("Pemain", tagOf(res.userJid)),
    uiField("Level", `*Lv.${String(res.currentLevel)}* (${res.experience.toLocaleString("id-ID")} XP)`),
    uiField("Rank", `*${res.currentRank}* -> ${res.nextRank ? `*${res.nextRank}*` : "*MAX*"}`),
    "",
    ...levelReadyNote,
    uiSection("Progres Level"),
    uiBullet(uiBar(res.levelProgressPercent, 100)),
    uiBullet(`Kurang *${res.xpToNextLevel.toLocaleString("id-ID")} XP* ke Lv.${String(res.currentLevel + 1)}`),
    "",
    uiSection("Progres Rank"),
    uiBullet(uiBar(res.rankProgressPercent, 100)),
    uiBullet(res.nextRank ? `Kurang *${res.xpToNextRank.toLocaleString("id-ID")} XP* ke ${res.nextRank}` : "Tier tertinggi tercapai"),
    "",
    uiSection("Estimasi Aksi Menuju Target"),
    uiBullet(`.kuis (~80 XP): ~${String(res.estimatedKuisRuns)}x`),
    uiBullet(`.kerja (~90 XP): ~${String(res.estimatedKerjaRuns)}x`),
    uiBullet(`.serangboss (~350 XP): ~${String(res.estimatedBossRuns)}x`),
    ...milestoneLines,
    "",
    uiQuickNav([".levelup", ".statistik"]),
  ].join("\n");
}

export function formatPlayerStatisticsMessage(s: PlayerStatisticsResult): string {
  return [
    uiHeader("STATISTIK LENGKAP"),
    uiField("Pemain", `${tagOf(s.userJid)}${s.customTitle ? ` [${s.customTitle}]` : ""}`),
    uiField("Tier", `*${s.rank}* · Lv.${String(s.level)} (Prestige ${String(s.prestige)})`),
    uiField("Peringkat", `Kaya #${String(s.wealthRank)} · XP #${String(s.xpRank)} · Lv #${String(s.levelRank)}`),
    uiField("Tempur", `Power *${s.combatPower.toLocaleString("id-ID")}* · HP ${String(s.hp)}/100`),
    uiField("Skill", `SP Bebas ${String(s.unspentSkillPoints)}/${String(s.totalSkillPoints)}`),
    "",
    uiSection("Keuangan & Saldo"),
    uiBullet(`Total Kas: *${formatCompactRupiah(s.totalCash)}*`),
    uiBullet(`Dompet / ATM: ${formatCompactRupiah(s.wallet)} / ${formatCompactRupiah(s.bank)}`),
    uiBullet(`Total Cuan: ${formatCompactRupiah(s.totalMoneyEarned)}`),
    uiBullet(`Donasi: ${formatCompactRupiah(s.totalDonated)}`),
    uiBullet(`Poin & Limit: ${s.pointsBalance.toLocaleString("id-ID")} Poin · ${s.limitBalance.toLocaleString("id-ID")} Limit`),
    "",
    uiSection("Aktivitas & Karir"),
    uiBullet(`Game: ${String(s.gamesWon)}/${String(s.gamesPlayed)} (${String(s.winRatePercent)}% menang)`),
    uiBullet(`Streak: ${String(s.currentStreak)}h (Rekor ${String(s.longestStreak)}h)`),
    uiBullet(`Chat: ${s.messageCount.toLocaleString("id-ID")}x pesan`),
    uiBullet(`Properti & Kartu: ${String(s.propertyUnits)} Prop · ${String(s.uniqueCards)} Kartu · ${String(s.achievementsCount)} Lencana`),
    uiBullet(`Karir: ${s.careerLabel}`),
    uiBullet(`Startup: ${s.startupLabel}`),
    uiBullet(`Geng: ${s.clanLabel}`),
  ].join("\n");
}
