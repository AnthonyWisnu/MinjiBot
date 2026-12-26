import { formatRupiah } from "../../utils/currency";
import { uiBoldField, uiField, uiHeader } from "../../utils/mobileUi";
import type { SlotPlayResult } from "./slotGame.service";

export function formatSlotResult(result: SlotPlayResult): string {
  const [first, second, third] = result.reels;
  const label = result.status === "super_jackpot" ? "SUPER JACKPOT" :
    result.status === "jackpot" ? "JACKPOT" : result.status === "match_two" ? "Menang 2 Simbol" : "Belum Beruntung";
  const netDelta = result.payout - result.bet;
  const netLabel = netDelta >= 0n
    ? `Untung bersih +${formatRupiah(netDelta)}`
    : `Rugi -${formatRupiah(-netDelta)}`;
  const xpQuota = result.dailyXpLimit
    ? ` (Kuota XP Kasino: ${String(result.dailyXpUsed ?? 0)}/${String(result.dailyXpLimit)} XP)`
    : "";
  return [
    uiHeader("MINJI SLOT"),
    uiBoldField("Hasil", `[ ${first} | ${second} | ${third} ] (${label})`),
    uiField("Taruhan", formatRupiah(result.bet)),
    uiField("Kembali", `${formatRupiah(result.payout)} (${netLabel})`),
    uiField("Bonus XP", `+${String(result.xp)} XP${xpQuota}`),
    uiField("Dompet", formatRupiah(result.balance)),
    ...(result.isAllIn && result.payout === 0n ? ["Taruhan seluruh saldo berisiko menghabiskan uangmu."] : []),
  ].join("\n");
}
