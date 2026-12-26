import { COUPLE_BONUS_MONEY, COUPLE_BONUS_XP } from "../../../services/fun/couple.service";
import { formatRupiah } from "../../../utils/currency";
import { uiBullet, uiHeader } from "../../../utils/mobileUi";
import { tag } from "./funContext";

export function formatProposalReply(proposerJid: string, targetJid: string): string {
  return [
    uiHeader("NEMBAK JADIAN"),
    "",
    `${tag(proposerJid)} baru saja menyatakan perasaannya ke ${tag(targetJid)}.`,
    "",
    `${tag(targetJid)}, ketik *.terima* untuk jadian (+${formatRupiah(COUPLE_BONUS_MONEY)} & +${String(COUPLE_BONUS_XP)} XP) atau *.tolak* untuk menolak.`,
    "_Berlaku selama 10 menit._",
  ].join("\n");
}

export function formatCoupleAcceptedReply(res: {
  proposerJid: string;
  targetJid: string;
  bonusMoney: bigint;
  bonusXp: number;
}): string {
  const bonusLine =
    res.bonusMoney > 0n
      ? uiBullet(`Hadiah Jadian: +${formatRupiah(res.bonusMoney)} & +${String(res.bonusXp)} XP masing-masing`)
      : uiBullet("Hadiah Jadian: _(Cooldown bonus 7 hari masih aktif | jadian resmi tanpa bonus ganda)_");

  return [
    uiHeader("RESMI JADIAN"),
    "",
    `Selamat! ${tag(res.proposerJid)} & ${tag(res.targetJid)} sekarang resmi berpasangan di grup ini.`,
    bonusLine,
    "",
    "_Ketik .cekpacar untuk melihat status pasangan kalian._",
  ].join("\n");
}

export function formatCoupleRejectedReply(proposerJid: string, targetJid: string): string {
  return [
    uiHeader("LAMARAN DITOLAK"),
    "",
    `Yah, ${tag(targetJid)} menolak cinta dari ${tag(proposerJid)}.`,
    "Yang sabar ya.",
  ].join("\n");
}

export function formatCoupleBreakupReply(userJid: string, exPartnerJid: string): string {
  return [
    uiHeader("STATUS PUTUS"),
    "",
    `${tag(userJid)} memutuskan hubungan dengan ${tag(exPartnerJid)}.`,
    "Semoga tetap berteman baik di grup.",
  ].join("\n");
}

export function formatCoupleStatusReply(
  userJid: string,
  partnerJid: string,
  durationText?: string,
): string {
  return [
    uiHeader("STATUS PASANGAN"),
    "",
    uiBullet(`Member: ${tag(userJid)}`),
    uiBullet(`Pasangan: ${tag(partnerJid)}`),
    uiBullet(`Durasi: ${durationText ?? "baru saja"}`),
  ].join("\n");
}

export function formatRandomMatchReply(match: {
  firstJid: string;
  secondJid: string;
  compatibility: number;
  comment: string;
}): string {
  return [
    uiHeader("RAMALAN JODOH GRUP"),
    "",
    "Pasangan acak hari ini:",
    `${tag(match.firstJid)} + ${tag(match.secondJid)}`,
    "",
    uiBullet(`Kecocokan: *${String(match.compatibility)}%*`),
    uiBullet(`Kata Minji: ${match.comment}`),
  ].join("\n");
}
