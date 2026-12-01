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
import { uiBoldField, uiBullet, uiField, uiHeader, uiQuickNav, uiSection } from "../../../utils/mobileUi";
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
    uiHeader("PELANTIKAN PRESIDEN GRUP"),
    uiField("Presiden Terpilih", tagOf(winnerJid)),
    uiField("Slogan", `"${fin.winnerSlogan}"`),
    uiBoldField("Perolehan Suara", `${String(fin.winnerVotes)} / ${String(fin.totalVotes)} suara`),
    uiField("Bonus Pelantikan", `+${String(fin.xpAwarded)} XP`),
    uiField("Masa Jabatan", "7 Hari"),
    "",
    uiSection("Hasil Rekapitulasi"),
    ...rankLines,
    "",
    uiQuickNav([".presiden", ".bagianggaran [jumlah]"]),
  ].join("\n");

  return {
    scene: "istana_presiden",
    headline: "PRESIDEN BARU DILANTIK",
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
    uiHeader("PEMILU BELUM DIBUKA"),
    uiField("Presiden Aktif", tagOf(presidentJid)),
    uiField("Sisa Jabatan", formatRemainingDuration(remainingMs)),
    "",
    "Pemilu baru bisa dimulai setelah masa jabatan berakhir, atau rebut tahta lewat .kudeta.",
  ].join("\n");
}

export function buildAutoFinalizedBanner(
  res: ElectionInspectResult,
  winnerJid: string,
): SendEventBannerOptions {
  const caption = [
    uiHeader("HASIL PEMILU GRUP"),
    uiField("Presiden Baru", tagOf(winnerJid)),
    uiBoldField("Perolehan", `${String(res.winnerVotes)} / ${String(res.totalVotes)} suara`),
    uiField("Bonus", `+${String(res.winnerXpBonus)} XP`),
    uiField("Masa Jabatan", "7 Hari"),
    "",
    uiQuickNav([".presiden", ".bagianggaran"]),
  ].join("\n");

  return {
    scene: "istana_presiden",
    headline: "PRESIDEN BARU DILANTIK",
    subjectName: tagOf(winnerJid),
    targetUserJid: winnerJid,
    details: [
      `Suara: ${String(res.winnerVotes)} / ${String(res.totalVotes)}`,
      "Masa Jabatan 7 Hari Dimulai",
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
            `*${String(c.index)}.* ${tagOf(c.userJid)} (*${String(c.votes)}* suara | ${String(c.percent)}%)`,
            uiBullet(`Slogan: _"${c.slogan}"_`),
          ].join("\n"),
        )
      : [
          uiBullet(`_Belum ada calon (Min Lv.${String(CANDIDATE_MIN_LEVEL)}, biaya ${formatCompactRupiah(CANDIDATE_REGISTRATION_FEE)})._`),
        ];

  return {
    text: [
      uiHeader(res.mode === "started" ? "PEMILU GRUP DIBUKA" : "PEMILU GRUP AKTIF"),
      uiField("Sisa Waktu", formatRemainingDuration(res.remainingMs)),
      uiField("Partisipasi", `${String(res.totalVotes)} pemilih`),
      "",
      uiSection("Daftar Calon Presiden"),
      ...candLines,
      "",
      uiQuickNav([".daftarcalon <slogan>", ".coblos @calon", ".pemilu lantik"]),
    ].join("\n"),
    mentions: res.candidates.map((c) => c.userJid),
  };
}

export function formatCandidateRegisteredMessage(res: RegisterCandidateResult): string {
  return [
    uiHeader("PENDAFTARAN CAPRES SAH"),
    uiBoldField("Nomor Urut", `#${String(res.candidateNumber)}`),
    uiField("Kandidat", tagOf(res.candidateJid)),
    uiField("Slogan", `"${res.slogan}"`),
    uiField("Biaya", `-${formatRupiah(res.feePaid)} (masuk Kas Negara)`),
    uiField("Dompetmu", formatRupiah(res.currentMoney)),
    "",
    `Ajak warga grup mencoblosmu lewat .coblos @${res.candidateJid.split("@")[0] ?? ""} atau .coblos ${String(res.candidateNumber)}.`,
  ].join("\n");
}

export function formatVoteCastMessage(res: CastVoteResult): string {
  return [
    uiHeader("SUARA SAH TERCATAT"),
    uiField("Pemilih", tagOf(res.voterJid)),
    uiField("Memilih", tagOf(res.candidateJid)),
    uiBoldField("Suara Calon", `${String(res.candidateVotes)} / ${String(res.totalVotes)} total suara`),
    uiField("Apresiasi", `+${String(res.xpGained)} XP partisipasi Pemilu`),
  ].join("\n");
}
