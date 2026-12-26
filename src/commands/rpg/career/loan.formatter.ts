import type {
  LoanActionResult,
  LoanOverview,
} from "../../../services/rpg/careerPrestige.service";
import {
  PINJOL_COLLATERAL_MIN_CAREER_LEVEL,
  PINJOL_INTEREST_PERCENT,
  PINJOL_LATE_FEE_DAILY_PCT,
  PINJOL_LATE_FEE_MAX_PCT,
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
      uiField("Denda Telat", `+${String(PINJOL_LATE_FEE_DAILY_PCT)}%/hari (maks +${String(PINJOL_LATE_FEE_MAX_PCT)}%)`),
      uiField("Kolateral", `Karir Lv.${String(PINJOL_COLLATERAL_MIN_CAREER_LEVEL)}+ atau punya Properti`),
      "",
      uiQuickNav([`.pinjam <uang> (min ${formatCompactRupiah(PINJOL_MIN_AMOUNT)})`]),
    ].join("\n");
  }

  const lateFee = info.lateFee ?? 0n;
  const overdueDays = info.overdueDays ?? 0;
  const status = info.overdue
    ? `*MENUNGGAK* (${overdueDays > 0 ? `${String(overdueDays)} hari, ` : ""}potong 50% income)`
    : `Jatuh tempo ${formatRemainingDuration(info.remainingMs)}`;

  return [
    uiHeader("TAGIHAN PINJOL AKTIF"),
    uiField("Nasabah", tagOf(sender)),
    uiField("Pokok", formatCompactRupiah(info.principal)),
    uiField("Bunga", formatCompactRupiah(info.interest)),
    ...(lateFee > 0n ? [uiField("Denda Telat", `+${formatCompactRupiah(lateFee)}`)] : []),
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
    uiField("Tenor", `48 jam (telat +${String(PINJOL_LATE_FEE_DAILY_PCT)}%/hari + razia Debt Collector)`),
    uiField("Dompet", formatRupiah(res.currentMoney)),
  ].join("\n");
}

export function formatLoanRepayMessage(sender: string, res: LoanActionResult): string {
  const statusLine =
    res.totalDebtRemaining <= 0n
      ? uiBoldField("Status", "LUNAS - Bebas dari Debt Collector")
      : uiField("Sisa Utang", formatRupiah(res.totalDebtRemaining));
  const bankPaid = res.bankPaid ?? 0n;
  const walletPaid = res.walletPaid ?? 0n;
  const sourceLine =
    bankPaid > 0n && walletPaid > 0n
      ? uiField("Sumber", `Bank ${formatRupiah(bankPaid)} + Dompet ${formatRupiah(walletPaid)}`)
      : bankPaid > 0n
        ? uiField("Sumber", "Bank/ATM")
        : uiField("Sumber", "Dompet");

  return [
    uiHeader("PEMBAYARAN PINJOL"),
    uiField("Nasabah", tagOf(sender)),
    uiField("Dibayar", `-${formatRupiah(res.amount)}`),
    sourceLine,
    statusLine,
    ...(res.currentBank !== undefined ? [uiField("Sisa Bank", formatRupiah(res.currentBank))] : []),
    uiField("Sisa Dompet", formatRupiah(res.currentMoney)),
  ].join("\n");
}
