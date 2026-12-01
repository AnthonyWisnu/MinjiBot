import type { AssetSummary } from "../../../services/rpg/careerPrestige.service";
import { formatCompactRupiah, formatRupiah } from "../../../utils/currency";
import { tagOf } from "./careerContext";

export function formatBlackCardCaption(target: string, summary: AssetSummary): string {
  return [
    "*── [ MINJIBOT BLACK CARD ] ──*",
    `Pemilik  : ${tagOf(target)}`,
    `Net Worth: *${formatRupiah(summary.netWorth)}*`,
    `Rank     : *${summary.rank}* (Lv.${String(summary.level)} | Prestige ★${String(summary.prestige)})`,
    ...(summary.featuredPet
      ? [
          `Pet      : *${summary.featuredPet.label}* (Lv.${String(summary.featuredPet.level)} | Power ${String(summary.featuredPet.power)})`,
        ]
      : []),
    ...(summary.wealthPosition > 0
      ? [`Peringkat: Top #${String(summary.wealthPosition)} Terkaya di Grup`]
      : []),
  ].join("\n");
}

export function formatNetWorthMessage(target: string, s: AssetSummary): string {
  return [
    "*── [ RINCIAN KEKAYAAN BERSIH ] ──*",
    `Pemilik   : ${tagOf(target)}`,
    `Tier      : *${s.rank}* | Lv.${String(s.level)} | Prestige ★${String(s.prestige)}`,
    "",
    `- Dompet    : ${formatCompactRupiah(s.moneyBalance)}`,
    `- Bank      : ${formatCompactRupiah(s.bankBalance)}`,
    `- Deposito  : ${formatCompactRupiah(s.depositoValue)}`,
    `- Saham     : ${formatCompactRupiah(s.stocksValue)}`,
    `- Kripto    : ${formatCompactRupiah(s.cryptoValue)}`,
    `- Properti  : ${formatCompactRupiah(s.propertyValue)}`,
    `- Startup   : ${formatCompactRupiah(s.startupValuation)}${s.startupName ? ` (${s.startupName})` : ""}`,
    `- Utang     : -${formatCompactRupiah(s.loanDebt)}`,
    "",
    `*Net Worth  : ${formatRupiah(s.netWorth)}*`,
    "_Cetak kartu VIP: ketik .flex_",
  ].join("\n");
}
