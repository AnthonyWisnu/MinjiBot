import {
  CANDIDATE_MIN_LEVEL,
  CANDIDATE_REGISTRATION_FEE,
  type CastVoteResult,
  type ElectionFinalizeResult,
  type ElectionInspectResult,
  type RegisterCandidateResult,
} from "../../../services/rpg/politicsClanAnalytics.service";
import {
  formatCompactRupiah,
  formatRemainingDuration,
  formatRupiah,
} from "../../../utils/currency";
import type { SendEventBannerOptions } from "../../../utils/eventBannerSender";
import { tagOf } from "./politicsContext";

export function buildElectionFinalizedBanner(
  fin: ElectionFinalizeResult,
  winnerJid: string,
): SendEventBannerOptions {
  const rankLines = fin.ranking.slice(0, 5).map(
    (c, idx) =>
      `${String(idx + 1)}. ${tagOf(c.userJid)} - ${String(c.votes)} suara (${String(c.percent)}%)`,
  );
  const mentions = Array.from(new Set([winnerJid, ...fin.ranking.map((r) => r.userJid)]));
  const caption = [
    "*── [ PELANTIKAN PRESIDEN GRUP ] ──*",
    `Presiden Terpilih : ${tagOf(winnerJid)}`,
    `Slogan            : "${fin.winnerSlogan}"`,
    `Perolehan Suara   : *${String(fin.winnerVotes)}* / ${String(fin.totalVotes)} suara`,
    `Bonus Pelantikan  : +${String(fin.xpAwarded)} XP`,
    `Masa Jabatan      : 7 Hari`,
    "",
    "*Hasil Rekapitulasi:*",
    ...rankLines,
    "",
    "Cek istana: *.presiden* | Cairkan Kas Negara: *.bagianggaran [jumlah]*",
  ].join("\n");

  return {
    scene: "istana_presiden",
    headline: "PRESIDEN BARU DILANTIK!",
    subjectName: tagOf(winnerJid),
    targetUserJid: winnerJid,
    details: [
      `Perolehan: ${String(fin.winnerVotes)} dari ${String(fin.totalVotes)} suara`,
      `Masa Jabatan: 7 Hari (+${String(fin.xpAwarded)} XP)`,
    ],
    caption,
    mentions,
  };
}

export function formatPresidentServingMessage(presidentJid: string, remainingMs: number): string {
  return [
    "*── [ PEMILU BELUM DIBUKA ] ──*",
    `Presiden Aktif : ${tagOf(presidentJid)}`,
    `Sisa Jabatan   : ${formatRemainingDuration(remainingMs)}`,
    "",
    "Pemilu baru otomatis bisa dimulai setelah masa jabatan berakhir, atau rebut tahta lewat *.kudeta*!",
  ].join("\n");
}

export function buildAutoFinalizedBanner(
  res: ElectionInspectResult,
  winnerJid: string,
): SendEventBannerOptions {
  const caption = [
    "*── [ HASIL PEMILU GRUP ] ──*",
    `Presiden Baru : ${tagOf(winnerJid)}`,
    `Perolehan     : *${String(res.winnerVotes)}* / ${String(res.totalVotes)} suara`,
    `Bonus         : +${String(res.winnerXpBonus)} XP`,
    `Masa Jabatan  : 7 Hari`,
    "",
    "Cek status: *.presiden* | Salurkan subsidi: *.bagianggaran*",
  ].join("\n");

  return {
    scene: "istana_presiden",
    headline: "PRESIDEN BARU DILANTIK!",
    subjectName: tagOf(winnerJid),
    targetUserJid: winnerJid,
    details: [
      `Suara: ${String(res.winnerVotes)} / ${String(res.totalVotes)}`,
      "Masa Jabatan 7 Hari Dimulai!",
    ],
    caption,
    mentions: [winnerJid],
  };
}

export function formatActiveElectionMessage(
  res: ElectionInspectResult,
): { text: string; mentions: string[] } {
  const candLines =
    res.candidates.length > 0
      ? res.candidates.map((c) =>
          [
            `*${String(c.index)}.* ${tagOf(c.userJid)}`,
            `  ├ Suara  : *${String(c.votes)}* (${String(c.percent)}%)`,
            `  └ Slogan : _"${c.slogan}"_`,
          ].join("\n"),
        )
      : [
          `  _Belum ada calon (Min Lv.${String(CANDIDATE_MIN_LEVEL)}, biaya ${formatCompactRupiah(CANDIDATE_REGISTRATION_FEE)})._`,
        ];

  return {
    text: [
      res.mode === "started" ? "╭─〔 PEMILU GRUP DIBUKA! 〕─╮" : "╭─〔 PEMILU GRUP AKTIF 〕─╮",
      `│ Sisa Waktu : ${formatRemainingDuration(res.remainingMs)}`,
      `│ Partisipasi: ${String(res.totalVotes)} pemilih`,
      res.mode === "started" ? "╰──────────────────────────╯" : "╰────────────────────────╯",
      "",
      "*Daftar Calon Presiden:*",
      ...candLines,
      "",
      "*Perintah Cepat:*",
      "• `.daftarcalon <slogan>`",
      "• `.coblos @calon` atau `.coblos <no>` (+50 XP)",
      "• `.pemilu lantik` (Admin/Owner)",
    ].join("\n"),
    mentions: res.candidates.map((c) => c.userJid),
  };
}

export function formatCandidateRegisteredMessage(res: RegisterCandidateResult): string {
  return [
    "*── [ PENDAFTARAN CAPRES SAH ] ──*",
    `Nomor Urut : *#${String(res.candidateNumber)}*`,
    `Kandidat   : ${tagOf(res.candidateJid)}`,
    `Slogan     : "${res.slogan}"`,
    `Biaya      : -${formatRupiah(res.feePaid)} (masuk Kas Negara)`,
    `Dompetmu   : ${formatRupiah(res.currentMoney)}`,
    "",
    `Ajak warga grup mencoblosmu lewat *.coblos @${res.candidateJid.split("@")[0] ?? ""}* atau *.coblos ${String(res.candidateNumber)}*!`,
  ].join("\n");
}

export function formatVoteCastMessage(res: CastVoteResult): string {
  return [
    "*── [ SUARA SAH TERCATAT ] ──*",
    `Pemilih     : ${tagOf(res.voterJid)}`,
    `Memilih     : ${tagOf(res.candidateJid)}`,
    `Suara Calon : *${String(res.candidateVotes)}* / ${String(res.totalVotes)} total suara`,
    `Apresiasi   : +${String(res.xpGained)} XP partisipasi Pemilu!`,
  ].join("\n");
}
