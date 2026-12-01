import type { DuelResolution, PendingDuel } from "../../../services/rpg/duel.service";
import type { CasinoResult } from "../../../services/rpg/rpgEconomy.service";
import { absBigInt, formatRupiah } from "../../../utils/currency";
import { uiBullet, uiHeader } from "../../../utils/mobileUi";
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
    uiHeader("MINJI CASINO"),
    "",
    uiBullet(`Dadu Kamu: [${String(res.playerDice[0])}] + [${String(res.playerDice[1])}] = *${String(pSum)}*`),
    uiBullet(`Dadu Bandar: [${String(res.dealerDice[0])}] + [${String(res.dealerDice[1])}] = *${String(dSum)}*`),
    "",
    `*${verdict}*`,
    uiBullet(`XP Didapat: +${String(res.xpGained)} XP`),
    uiBullet(`Dompetmu: ${formatRupiah(res.currentMoney)}`),
  ].join("\n");
}

/** Memformat pesan tantangan duel PvP baru. */
export function formatDuelChallengeMessage(pending: PendingDuel): string {
  return [
    uiHeader("TANTANGAN DUEL PVP"),
    "",
    `${phoneTag(pending.challengerJid)} menantang ${phoneTag(pending.opponentJid)} duel taruhan.`,
    uiBullet(`Taruhan: ${formatRupiah(pending.betAmount)} (Total pot: ${formatRupiah(pending.betAmount * 2n)})`),
    uiBullet("Waktu: 3 menit"),
    "",
    `${phoneTag(pending.opponentJid)} ketik .terimaduel untuk menerima atau .tolakduel untuk menolak.`,
  ].join("\n");
}

/** Memformat hasil penyelesaian duel PvP. */
export function formatDuelResultMessage(res: DuelResolution): string {
  return [
    uiHeader("HASIL DUEL PVP"),
    "",
    uiBullet(`${phoneTag(res.challengerJid)}: kekuatan *${String(res.challengerRoll)}*`),
    uiBullet(`${phoneTag(res.opponentJid)}: kekuatan *${String(res.opponentRoll)}*`),
    "",
    `PEMENANG: ${phoneTag(res.winnerJid)} (+${formatRupiah(res.betAmount)} & +${String(res.winnerXpGained ?? 60)} XP)`,
    `KALAH: ${phoneTag(res.loserJid)} (-${formatRupiah(res.betAmount)} & +${String(res.loserXpGained ?? 20)} XP)`,
    "",
    uiBullet(`Dompet Pemenang: ${formatRupiah(res.winnerMoney)}`),
  ].join("\n");
}
