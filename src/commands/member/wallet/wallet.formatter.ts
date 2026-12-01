import type { LevelUpResult } from "../../../services/member/level.service";
import type { PeriodicClaimResult } from "../../../services/member/periodicReward.service";
import type {
  BankTransferResult as BankTxResult,
  MoneyToPointsResult,
} from "../../../services/member/walletBank.service";
import { formatRupiah } from "../../../utils/currency";

export function formatDepositReply(result: BankTxResult): string {
  return [
    "*[ SETOR BANK / ATM ]*",
    `Setoran: ${formatRupiah(result.amount)}`,
    `Dompet: ${formatRupiah(result.moneyBalance)}`,
    `Saldo Bank: ${formatRupiah(result.bankBalance)}`,
    "",
    "Catatan: Saldo Bank aman dari .maling dan .pajak @user, namun tetap dihitung dalam Net Worth untuk Pajak Kekayaan Top 10 (> Rp 200 Jt).",
  ].join("\n");
}

export function formatWithdrawReply(result: BankTxResult): string {
  return [
    "*[ TARIK TUNAI ATM ]*",
    `Penarikan: ${formatRupiah(result.amount)}`,
    `Dompet: ${formatRupiah(result.moneyBalance)}`,
    `Saldo Bank: ${formatRupiah(result.bankBalance)}`,
  ].join("\n");
}

export function formatExchangeReply(result: MoneyToPointsResult): string {
  return [
    "*[ TUKAR UANG KE POIN ]*",
    `Uang dipakai: ${formatRupiah(result.moneySpent)}`,
    `Poin didapat: +${result.pointsGained.toLocaleString("id-ID")} Poin`,
    `Sisa Dompet: ${formatRupiah(result.moneyBalance)}`,
    `Total Poin: ${result.pointsBalance.toLocaleString("id-ID")} Poin`,
  ].join("\n");
}

export function formatPeriodicRewardReply(
  label: "MINGGUAN" | "BULANAN",
  result: PeriodicClaimResult,
): string {
  return [
    `*[ BONUS ${label} ]*`,
    `Rank: *${result.rank}*`,
    `Uang: +${formatRupiah(result.moneyGained)}`,
    `Poin: +${result.pointsGained.toLocaleString("id-ID")} Poin`,
    `XP: +${result.xpGained.toLocaleString("id-ID")} XP`,
    `Limit: +${String(result.limitGained)} Limit`,
    `Dompet: ${formatRupiah(result.currentMoney)} | Poin: ${result.currentPoints.toLocaleString("id-ID")} Poin | Limit: ${String(result.currentLimit)} Limit`,
  ].join("\n");
}

export function formatLevelUpStatusReply(result: LevelUpResult, needed: number): string {
  return [
    "*[ STATUS LEVEL ]*",
    `Level saat ini: Lv.${String(result.oldLevel)}`,
    `XP saat ini: ${result.currentXp.toLocaleString("id-ID")} / ${result.nextLevelXp.toLocaleString("id-ID")} XP`,
    `Kurang: ${needed.toLocaleString("id-ID")} XP lagi untuk Lv.${String(result.oldLevel + 1)}`,
    "Kumpulkan XP dari .daily, .weekly, game, atau aktivitas RPG.",
  ].join("\n");
}

export function formatLevelUpSuccessReply(phone: string, result: LevelUpResult): string {
  return [
    "*[ LEVEL UP ]*",
    `Selamat @${phone}! Naik dari *Lv.${String(result.oldLevel)}* ke *Lv.${String(result.newLevel)}* (+${String(result.levelsGained)} level)!`,
    `Uang: +${formatRupiah(result.moneyGained)} | Poin: +${result.pointsGained.toLocaleString("id-ID")} Poin | Limit: +${String(result.limitGained)} Limit`,
    `Target Lv.${String(result.newLevel + 1)}: ${result.currentXp.toLocaleString("id-ID")} / ${result.nextLevelXp.toLocaleString("id-ID")} XP`,
  ].join("\n");
}
