import type { AssetSummary } from "../../../services/rpg/careerPrestige.service";
import { formatCompactRupiah, formatRupiah } from "../../../utils/currency";
import { uiBoldField, uiBullet, uiField, uiHeader, uiQuickNav } from "../../../utils/mobileUi";
import { tagOf } from "./careerContext";

export function formatBlackCardCaption(target: string, summary: AssetSummary): string {
  return [
    uiHeader("MINJIBOT BLACK CARD"),
    uiField("Pemilik", tagOf(target)),
    uiBoldField("Total Kekayaan", formatRupiah(summary.netWorth)),
    uiField("Rank", `*${summary.rank}* (Lv.${String(summary.level)} · Prestige ${String(summary.prestige)})`),
    ...(summary.featuredPet
      ? [
          uiField(
            "Pet",
            `*${summary.featuredPet.label}* (Lv.${String(summary.featuredPet.level)} · Power ${String(summary.featuredPet.power)})`,
          ),
        ]
      : []),
    ...(summary.wealthPosition > 0
      ? [uiField("Peringkat", `Top #${String(summary.wealthPosition)} Terkaya di Grup`)]
      : []),
  ].join("\n");
}

export function formatNetWorthMessage(target: string, s: AssetSummary): string {
  return [
    uiHeader("RINCIAN KEKAYAAN BERSIH"),
    uiField("Pemilik", tagOf(target)),
    uiField("Tier", `*${s.rank}* · Lv.${String(s.level)} · Prestige ${String(s.prestige)}`),
    "",
    uiBullet(`Dompet: ${formatCompactRupiah(s.moneyBalance)}`),
    uiBullet(`Bank: ${formatCompactRupiah(s.bankBalance)}`),
    uiBullet(`Deposito: ${formatCompactRupiah(s.depositoValue)}`),
    uiBullet(`Saham: ${formatCompactRupiah(s.stocksValue)}`),
    uiBullet(`Kripto: ${formatCompactRupiah(s.cryptoValue)}`),
    uiBullet(`Properti: ${formatCompactRupiah(s.propertyValue)}`),
    uiBullet(`Startup: ${formatCompactRupiah(s.startupValuation)}${s.startupName ? ` (${s.startupName})` : ""}`),
    ...(s.inventoryValue && s.inventoryValue > 0n
      ? [uiBullet(`Aset Tas/Peti: ${formatCompactRupiah(s.inventoryValue)}`)]
      : []),
    uiBullet(`Utang: -${formatCompactRupiah(s.loanDebt)}`),
    ...(s.pendingWealthTax && s.pendingWealthTax > 0n
      ? [uiBullet(`Tunggakan Pajak: -${formatCompactRupiah(s.pendingWealthTax)}`)]
      : []),
    "",
    uiBoldField("Total Kekayaan", formatRupiah(s.netWorth)),
    uiQuickNav([".flex", ".portofolio"]),
  ].join("\n");
}
