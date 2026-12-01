import { formatRupiah } from "../../../utils/currency";
import { tag } from "./funContext";

export function formatProposalReply(proposerJid: string, targetJid: string): string {
  return [
    "*─── [ NEMBAK JADIAN ] ───*",
    "",
    `${tag(proposerJid)} baru saja menyatakan perasaannya ke ${tag(targetJid)}!`,
    "",
    `${tag(targetJid)}, ketik *.terima* untuk jadian (dapat bonus Rp 15.000 & +50 XP masing-masing!) atau *.tolak* untuk menolak.`,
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
      ? `• Hadiah Jadian : +${formatRupiah(res.bonusMoney)} & +${String(res.bonusXp)} XP masing-masing!`
      : "• Hadiah Jadian : _(Cooldown bonus 7 hari masih aktif — jadian resmi tanpa bonus ganda)_";

  return [
    "*─── [ RESMI JADIAN! ] ───*",
    "",
    `Selamat! ${tag(res.proposerJid)} & ${tag(res.targetJid)} sekarang resmi berpasangan di grup ini!`,
    bonusLine,
    "",
    "_Ketik .cekpacar untuk melihat status pasangan kalian._",
  ].join("\n");
}

export function formatCoupleRejectedReply(proposerJid: string, targetJid: string): string {
  return [
    "*─── [ LAMARAN DITOLAK ] ───*",
    "",
    `Yah... ${tag(targetJid)} menolak cinta dari ${tag(proposerJid)}.`,
    "Yang sabar ya, masih banyak ikan di kolam grup!",
  ].join("\n");
}

export function formatCoupleBreakupReply(userJid: string, exPartnerJid: string): string {
  return [
    "*─── [ STATUS PUTUS ] ───*",
    "",
    `${tag(userJid)} memutuskan hubungan dengan ${tag(exPartnerJid)}.`,
    "Semoga tetap berteman baik di grup ya!",
  ].join("\n");
}

export function formatCoupleStatusReply(
  userJid: string,
  partnerJid: string,
  durationText?: string,
): string {
  return [
    "*─── [ STATUS PASANGAN ] ───*",
    "",
    `• Member   : ${tag(userJid)}`,
    `• Pasangan : ${tag(partnerJid)}`,
    `• Durasi   : ${durationText ?? "baru saja"}`,
  ].join("\n");
}

export function formatRandomMatchReply(match: {
  firstJid: string;
  secondJid: string;
  compatibility: number;
  comment: string;
}): string {
  return [
    "*─── [ RAMALAN JODOH GRUP ] ───*",
    "",
    "Pasangan acak hari ini:",
    `${tag(match.firstJid)}  +  ${tag(match.secondJid)}`,
    "",
    `• Kecocokan : *${String(match.compatibility)}%*`,
    `• Kata Minji: ${match.comment}`,
  ].join("\n");
}
