import { formatRupiah } from "../../utils/currency";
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
    "*[ MINJI SLOT ]*",
    `Hasil: [ ${first} | ${second} | ${third} ] (${label})`,
    `Taruhan: ${formatRupiah(result.bet)}`,
    `Kembali: ${formatRupiah(result.payout)} (${netLabel})`,
    `XP: +${String(result.xp)} XP${xpQuota}`,
    `Saldo dompet: ${formatRupiah(result.balance)}`,
    ...(result.isAllIn && result.payout === 0n ? ["Taruhan seluruh saldo berisiko menghabiskan uangmu."] : []),
  ].join("\n");
}
