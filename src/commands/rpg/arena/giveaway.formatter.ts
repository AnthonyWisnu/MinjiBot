import type {
  ActiveDanaKaget,
  ActivePoinKaget,
  DanaKagetClaimResult,
  PoinKagetClaimResult,
  TraktirResult,
} from "../../../services/rpg/arenaGiveawayShop.service";
import { formatCompactRupiah, formatRupiah } from "../../../utils/currency";
import { tagOf } from "./arenaContext";

export function formatDanaKagetCaption(sender: string, drop: ActiveDanaKaget): string {
  return [
    "*── [ DANA KAGET SULTAN! ] ──*",
    `Donatur : ${tagOf(sender)}`,
    `Total   : *${formatRupiah(drop.totalAmount)}*`,
    `Kuota   : *${String(drop.totalQuota)} orang* (nominal acak!)`,
    "Masa    : 30 menit",
    "",
    "Cepat ketik *.ambilkaget* sebelum habis!",
  ].join("\n");
}

export function formatDanaKagetClaimMessage(sender: string, res: DanaKagetClaimResult): string {
  const tail = res.finished
    ? "Dana Kaget telah *HABIS TERBAGI*! Terima kasih untuk donaturnya!"
    : `Sisa Kuota: *${String(res.remainingQuota)}/${String(res.totalQuota)}* (Sisa ${formatCompactRupiah(res.remainingAmount)})`;

  return [
    "*── [ KLAIM DANA KAGET ] ──*",
    `${tagOf(sender)} berhasil merebut amplop dari ${tagOf(res.creatorJid)}!`,
    `Diterima : *+${formatRupiah(res.amountWon)}* (+${String(res.xpGained)} XP)`,
    `Dompet   : ${formatRupiah(res.currentMoney)}`,
    tail,
  ].join("\n");
}

export function formatPoinKagetCaption(sender: string, drop: ActivePoinKaget): string {
  return [
    "*── [ POIN KAGET GRUP! ] ──*",
    `Donatur : ${tagOf(sender)}`,
    `Total   : *${drop.totalPoints.toLocaleString("id-ID")} Poin*`,
    `Kuota   : *${String(drop.totalQuota)} orang*`,
    "Masa    : 30 menit",
    "",
    "Cepat ketik *.ambilpoin* sebelum ludes!",
  ].join("\n");
}

export function formatPoinKagetClaimMessage(sender: string, res: PoinKagetClaimResult): string {
  const tail = res.finished
    ? "Poin Kaget sudah *HABIS TERBAGI*!"
    : `Sisa Kuota: *${String(res.remainingQuota)}/${String(res.totalQuota)}* (Sisa ${res.remainingPoints.toLocaleString("id-ID")} Poin)`;

  return [
    "*── [ KLAIM POIN KAGET ] ──*",
    `${tagOf(sender)} kebagian poin dari ${tagOf(res.creatorJid)}!`,
    `Diterima  : *+${res.pointsWon.toLocaleString("id-ID")} Poin* (+${String(res.xpGained)} XP)`,
    `Saldo Poin: ${res.currentPoints.toLocaleString("id-ID")} Poin`,
    tail,
  ].join("\n");
}

export function formatTraktirCaption(sender: string, res: TraktirResult): string {
  const recipientTags = res.recipients.map((j) => tagOf(j)).join(", ");
  return [
    "*── [ TRAKTIRAN SULTAN! ] ──*",
    `Traktir oleh : ${tagOf(sender)} (+${String(res.xpGained)} XP)`,
    `Total Keluar : ${formatRupiah(res.totalSpent)}`,
    `Per Member   : *+${formatRupiah(res.shareEach)}* (${String(res.recipients.length)} orang)`,
    `Penerima     : ${recipientTags}`,
    `Sisa Dompet  : ${formatRupiah(res.currentMoney)}`,
  ].join("\n");
}
