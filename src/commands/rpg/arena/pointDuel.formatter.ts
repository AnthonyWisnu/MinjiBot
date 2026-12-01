import type {
  PendingPointDuel,
  PointDuelResolution,
} from "../../../services/rpg/arenaGiveawayShop.service";
import { tagOf } from "./arenaContext";

export function formatPointDuelChallengeMessage(pending: PendingPointDuel): string {
  return [
    "*── [ TANTANGAN DUEL POIN ] ──*",
    `${tagOf(pending.challengerJid)} menantang ${tagOf(pending.opponentJid)} adu nasib!`,
    `Taruhan : *${pending.betPoints.toLocaleString("id-ID")} Poin*`,
    "Waktu   : 3 menit",
    "",
    `${tagOf(pending.opponentJid)} ketik *.terimaduelpoin* atau *.tolakduelpoin*!`,
  ].join("\n");
}

export function formatPointDuelResultMessage(res: PointDuelResolution): string {
  return [
    "*── [ HASIL DUEL POIN ] ──*",
    `- ${tagOf(res.challengerJid)} : skor *${String(res.challengerRoll)}*`,
    `- ${tagOf(res.opponentJid)} : skor *${String(res.opponentRoll)}*`,
    "",
    `PEMENANG : ${tagOf(res.winnerJid)} (+${res.betPoints.toLocaleString("id-ID")} Poin & +${String(res.winnerXp)} XP)`,
    `KALAH    : ${tagOf(res.loserJid)} (-${res.betPoints.toLocaleString("id-ID")} Poin & +${String(res.loserXp)} XP)`,
    `Poin Pemenang: ${res.winnerPoints.toLocaleString("id-ID")} Poin`,
  ].join("\n");
}

export function formatPointDuelCancelledMessage(cancelled: PendingPointDuel): string {
  return `Tantangan duel poin antara ${tagOf(cancelled.challengerJid)} dan ${tagOf(cancelled.opponentJid)} dibatalkan.`;
}
