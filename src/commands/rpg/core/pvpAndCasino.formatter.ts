import type { DuelResolution, PendingDuel } from "../../../services/rpg/duel.service";
import type { CasinoResult } from "../../../services/rpg/rpgEconomy.service";
import { absBigInt, formatRupiah } from "../../../utils/currency";
import { phoneTag } from "./rpgContext";

/** Memformat hasil permainan dadu Minji Casino. */
export function formatCasinoCaption(res: CasinoResult): string {
  const pSum = res.playerDice[0] + res.playerDice[1];
  const dSum = res.dealerDice[0] + res.dealerDice[1];

  const verdict =
    res.outcome === "jackpot"
      ? `JACKPOT DOUBLE 6! Profit +${formatRupiah(res.netDelta)}`
      : res.outcome === "win"
        ? `MENANG! Profit +${formatRupiah(res.netDelta)}`
        : res.outcome === "draw"
          ? "SERI! Uang taruhan kembali utuh."
          : `KALAH! Taruhan hangus -${formatRupiah(absBigInt(res.netDelta))}`;

  return [
    "*─── [ MINJI CASINO ] ───*",
    "",
    `• Dadu Kamu   : [${String(res.playerDice[0])}] + [${String(res.playerDice[1])}] = *${String(pSum)}*`,
    `• Dadu Bandar : [${String(res.dealerDice[0])}] + [${String(res.dealerDice[1])}] = *${String(dSum)}*`,
    "",
    `*${verdict}*`,
    `• XP Didapat  : +${String(res.xpGained)} XP`,
    `• Dompetmu    : ${formatRupiah(res.currentMoney)}`,
  ].join("\n");
}

/** Memformat pesan tantangan duel PvP baru. */
export function formatDuelChallengeMessage(pending: PendingDuel): string {
  return [
    "*─── [ TANTANGAN DUEL PVP ] ───*",
    "",
    `${phoneTag(pending.challengerJid)} menantang ${phoneTag(pending.opponentJid)} duel taruhan!`,
    `• Taruhan : ${formatRupiah(pending.betAmount)} (Total pot: ${formatRupiah(pending.betAmount * 2n)})`,
    `• Waktu   : 3 menit`,
    "",
    `${phoneTag(pending.opponentJid)} ketik *.terimaduel* untuk menerima atau *.tolakduel* untuk menolak!`,
  ].join("\n");
}

/** Memformat hasil penyelesaian duel PvP. */
export function formatDuelResultMessage(res: DuelResolution): string {
  return [
    "*─── [ HASIL DUEL PVP ] ───*",
    "",
    `• ${phoneTag(res.challengerJid)} : kekuatan *${String(res.challengerRoll)}*`,
    `• ${phoneTag(res.opponentJid)} : kekuatan *${String(res.opponentRoll)}*`,
    "",
    `PEMENANG: ${phoneTag(res.winnerJid)} (+${formatRupiah(res.betAmount)} & +${String(res.winnerXpGained ?? 60)} XP)!`,
    `KALAH: ${phoneTag(res.loserJid)} (-${formatRupiah(res.betAmount)} & +${String(res.loserXpGained ?? 20)} XP)`,
    "",
    `• Dompet Pemenang : ${formatRupiah(res.winnerMoney)}`,
  ].join("\n");
}
