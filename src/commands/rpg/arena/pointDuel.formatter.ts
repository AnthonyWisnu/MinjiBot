import type {
  PendingPointDuel,
  PointDuelResolution,
} from "../../../services/rpg/arenaGiveawayShop.service";
import { uiBullet, uiField, uiHeader } from "../../../utils/mobileUi";
import { tagOf } from "./arenaContext";

export function formatPointDuelChallengeMessage(pending: PendingPointDuel): string {
  return [
    uiHeader("TANTANGAN DUEL POIN"),
    `${tagOf(pending.challengerJid)} menantang ${tagOf(pending.opponentJid)} adu nasib.`,
    uiField("Taruhan", `*${pending.betPoints.toLocaleString("id-ID")} Poin*`),
    uiField("Waktu", "3 menit"),
    "",
    `${tagOf(pending.opponentJid)} ketik .terimaduelpoin atau .tolakduelpoin.`,
  ].join("\n");
}

export function formatPointDuelResultMessage(res: PointDuelResolution): string {
  return [
    uiHeader("HASIL DUEL POIN"),
    uiBullet(`${tagOf(res.challengerJid)}: skor *${String(res.challengerRoll)}*`),
    uiBullet(`${tagOf(res.opponentJid)}: skor *${String(res.opponentRoll)}*`),
    "",
    uiField("PEMENANG", `${tagOf(res.winnerJid)} (+${res.betPoints.toLocaleString("id-ID")} Poin & +${String(res.winnerXp)} XP)`),
    uiField("KALAH", `${tagOf(res.loserJid)} (-${res.betPoints.toLocaleString("id-ID")} Poin & +${String(res.loserXp)} XP)`),
    uiField("Poin Pemenang", `${res.winnerPoints.toLocaleString("id-ID")} Poin`),
  ].join("\n");
}

export function formatPointDuelCancelledMessage(cancelled: PendingPointDuel): string {
  return `Tantangan duel poin antara ${tagOf(cancelled.challengerJid)} dan ${tagOf(cancelled.opponentJid)} dibatalkan.`;
}
