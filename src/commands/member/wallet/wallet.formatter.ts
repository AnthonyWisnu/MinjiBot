import type { LevelUpResult } from "../../../services/member/level.service";
import type { PeriodicClaimResult } from "../../../services/member/periodicReward.service";
import type {
  BankTransferResult as BankTxResult,
  MoneyToPointsResult,
} from "../../../services/member/walletBank.service";
import { formatRupiah } from "../../../utils/currency";
import { uiBalanceBlock, uiBoldField, uiField, uiHeader } from "../../../utils/mobileUi";

export function formatDepositReply(result: BankTxResult): string {
  return [
    uiHeader("SETOR BANK / ATM"),
    uiBoldField("Setoran", formatRupiah(result.amount)),
    uiField("Dompet", formatRupiah(result.moneyBalance)),
    uiField("Saldo Bank", formatRupiah(result.bankBalance)),
    "",
    "_Saldo Bank aman dari *.maling* dan *.pajak @anggota*, namun tetap dihitung dalam Total Kekayaan untuk Pajak Kekayaan Top 10 (> Rp 200 Jt)._",
  ].join("\n");
}

export function formatWithdrawReply(result: BankTxResult): string {
  return [
    uiHeader("TARIK TUNAI ATM"),
    uiBoldField("Penarikan", formatRupiah(result.amount)),
    uiField("Dompet", formatRupiah(result.moneyBalance)),
    uiField("Saldo Bank", formatRupiah(result.bankBalance)),
  ].join("\n");
}

export function formatExchangeReply(result: MoneyToPointsResult): string {
  return [
    uiHeader("TUKAR UANG KE POIN"),
    uiField("Uang dipakai", formatRupiah(result.moneySpent)),
    uiBoldField("Poin didapat", `+${result.pointsGained.toLocaleString("id-ID")} Poin`),
    uiField("Sisa Dompet", formatRupiah(result.moneyBalance)),
    uiField("Total Poin", `${result.pointsBalance.toLocaleString("id-ID")} Poin`),
  ].join("\n");
}

export function formatPeriodicRewardReply(
  label: "MINGGUAN" | "BULANAN",
  result: PeriodicClaimResult,
): string {
  return [
    uiHeader(`BONUS ${label}`),
    uiBoldField("Rank", result.rank),
    uiField("Uang", `+${formatRupiah(result.moneyGained)}`),
    uiField("Poin", `+${result.pointsGained.toLocaleString("id-ID")} Poin`),
    uiField("XP", `+${result.xpGained.toLocaleString("id-ID")} XP`),
    uiField("Limit", `+${String(result.limitGained)} Limit`),
    "",
    uiBalanceBlock([
      { label: "Dompet", value: formatRupiah(result.currentMoney) },
      { label: "Poin", value: `${result.currentPoints.toLocaleString("id-ID")} Poin` },
      { label: "Limit", value: `${String(result.currentLimit)} Limit` },
    ]),
  ].join("\n");
}

export function formatLevelUpStatusReply(result: LevelUpResult, needed: number): string {
  return [
    uiHeader("STATUS LEVEL"),
    uiBoldField("Level saat ini", `Lv.${String(result.oldLevel)}`),
    uiField("XP saat ini", `${result.currentXp.toLocaleString("id-ID")} / ${result.nextLevelXp.toLocaleString("id-ID")} XP`),
    uiField("Kurang", `${needed.toLocaleString("id-ID")} XP lagi untuk Lv.${String(result.oldLevel + 1)}`),
    "_Kumpulkan XP dari *.daily*, *.weekly*, game, atau aktivitas RPG._",
  ].join("\n");
}

export function formatLevelUpSuccessReply(phone: string, result: LevelUpResult): string {
  return [
    uiHeader("LEVEL UP"),
    `Selamat @${phone}! Naik dari *Lv.${String(result.oldLevel)}* ke *Lv.${String(result.newLevel)}* (+${String(result.levelsGained)} level)!`,
    uiField("Uang", `+${formatRupiah(result.moneyGained)}`),
    uiField("Poin", `+${result.pointsGained.toLocaleString("id-ID")} Poin`),
    uiField("Limit", `+${String(result.limitGained)} Limit`),
    uiField("Target Lv." + String(result.newLevel + 1), `${result.currentXp.toLocaleString("id-ID")} / ${result.nextLevelXp.toLocaleString("id-ID")} XP`),
  ].join("\n");
}
