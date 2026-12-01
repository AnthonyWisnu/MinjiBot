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
import { uiBoldField, uiField, uiHeader, uiQuickNav } from "../../../utils/mobileUi";
import { tagOf } from "./careerContext";

export function formatLoanOverviewMessage(sender: string, info: LoanOverview): string {
  if (!info.active) {
    return [
      uiHeader("KOPERASI PINJOL GRUP"),
      uiField("Nasabah", tagOf(sender)),
      uiBoldField("Status", "Bebas Utang"),
      uiBoldField("Rank", info.rank),
      uiField("Plafon", `Maks *${formatCompactRupiah(info.maxBorrowLimit)}*`),
      uiField("Bunga", `Flat ${String(PINJOL_INTEREST_PERCENT)}% (tenor 48 jam)`),
      "",
      uiQuickNav([`.pinjam <uang> (min ${formatCompactRupiah(PINJOL_MIN_AMOUNT)})`]),
    ].join("\n");
  }

  const status = info.overdue
    ? "*MENUNGGAK* (Potong 50% gaji/dividen)"
    : `Jatuh tempo ${formatRemainingDuration(info.remainingMs)}`;

  return [
    uiHeader("TAGIHAN PINJOL AKTIF"),
    uiField("Nasabah", tagOf(sender)),
    uiField("Pokok", formatCompactRupiah(info.principal)),
    uiField("Bunga", formatCompactRupiah(info.interest)),
    uiBoldField("Total", formatCompactRupiah(info.totalDue)),
    uiField("Status", status),
    "",
    uiQuickNav([".bayarutang all", ".bayarutang <uang>"]),
  ].join("\n");
}

export function formatLoanBorrowMessage(sender: string, res: LoanActionResult): string {
  return [
    uiHeader("PINJAMAN CAIR"),
    uiField("Nasabah", tagOf(sender)),
    uiField("Cair", `+${formatRupiah(res.amount)}`),
    uiBoldField("Tagihan", `${formatRupiah(res.totalDebtRemaining)} (bunga ${String(PINJOL_INTEREST_PERCENT)}%)`),
    uiField("Tenor", "48 jam (lewat tempo kena razia Debt Collector)"),
    uiField("Dompet", formatRupiah(res.currentMoney)),
  ].join("\n");
}

export function formatLoanRepayMessage(sender: string, res: LoanActionResult): string {
  const statusLine =
    res.totalDebtRemaining <= 0n
      ? uiBoldField("Status", "LUNAS - Bebas dari Debt Collector")
      : uiField("Sisa", formatRupiah(res.totalDebtRemaining));
  return [
    uiHeader("PEMBAYARAN PINJOL"),
    uiField("Nasabah", tagOf(sender)),
    uiField("Dibayar", `-${formatRupiah(res.amount)}`),
    statusLine,
    uiField("Dompet", formatRupiah(res.currentMoney)),
  ].join("\n");
}
