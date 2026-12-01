import type {
  LoanActionResult,
  LoanOverview,
} from "../../../services/rpg/careerPrestige.service";
import {
  PINJOL_INTEREST_PERCENT,
  PINJOL_MIN_AMOUNT,
} from "../../../services/rpg/careerPrestigeCatalog";
import {
  formatCompactRupiah,
  formatRemainingDuration,
  formatRupiah,
} from "../../../utils/currency";
import { tagOf } from "./careerContext";

export function formatLoanOverviewMessage(sender: string, info: LoanOverview): string {
  if (!info.active) {
    return [
      "╭─〔 KOPERASI PINJOL GRUP 〕─╮",
      `│ Nasabah : ${tagOf(sender)}`,
      "│ Status  : *Bebas Utang*",
      `│ Rank    : *${info.rank}*`,
      `│ Plafon  : Maks *${formatCompactRupiah(info.maxBorrowLimit)}*`,
      `│ Bunga   : Flat ${String(PINJOL_INTEREST_PERCENT)}% (tenor 48 jam)`,
      "╰───────────────────────────╯",
      "",
      "*Perintah Cepat:*",
      `• \`.pinjam <uang>\` (min ${formatCompactRupiah(PINJOL_MIN_AMOUNT)})`,
    ].join("\n");
  }

  const status = info.overdue
    ? "*MENUNGGAK!* (Potong 50% gaji/dividen)"
    : `Jatuh tempo ${formatRemainingDuration(info.remainingMs)}`;

  return [
    "╭─〔 TAGIHAN PINJOL AKTIF 〕─╮",
    `│ Nasabah : ${tagOf(sender)}`,
    `│ Pokok   : ${formatCompactRupiah(info.principal)}`,
    `│ Bunga   : ${formatCompactRupiah(info.interest)}`,
    `│ Total   : *${formatCompactRupiah(info.totalDue)}*`,
    `│ Status  : ${status}`,
    "╰───────────────────────────╯",
    "",
    "*Perintah Cepat:*",
    "• `.bayarutang all` | `.bayarutang <uang>`",
  ].join("\n");
}

export function formatLoanBorrowMessage(sender: string, res: LoanActionResult): string {
  return [
    "*── [ PINJAMAN CAIR! ] ──*",
    `Nasabah : ${tagOf(sender)}`,
    `Cair    : +${formatRupiah(res.amount)}`,
    `Tagihan : *${formatRupiah(res.totalDebtRemaining)}* (bunga ${String(PINJOL_INTEREST_PERCENT)}%)`,
    "Tenor   : 48 jam (lewat tempo kena razia Debt Collector!)",
    `Dompet  : ${formatRupiah(res.currentMoney)}`,
  ].join("\n");
}

export function formatLoanRepayMessage(sender: string, res: LoanActionResult): string {
  const statusLine =
    res.totalDebtRemaining <= 0n
      ? "Status  : *LUNAS! Bebas dari Debt Collector!*"
      : `Sisa    : ${formatRupiah(res.totalDebtRemaining)}`;
  return [
    "*── [ PEMBAYARAN PINJOL ] ──*",
    `Nasabah : ${tagOf(sender)}`,
    `Dibayar : -${formatRupiah(res.amount)}`,
    statusLine,
    `Dompet  : ${formatRupiah(res.currentMoney)}`,
  ].join("\n");
}
