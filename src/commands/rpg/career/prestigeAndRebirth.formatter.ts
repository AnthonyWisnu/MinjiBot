import type {
  PrestigeOverview,
  RebirthResult,
  TopPrestigeEntry,
} from "../../../services/rpg/careerPrestige.service";
import {
  PRESTIGE_BONUS_PERCENT_PER_STAR,
  PRESTIGE_MIN_PLAYER_LEVEL,
  PRESTIGE_REWARD_LIMIT,
  PRESTIGE_REWARD_POINTS,
} from "../../../services/rpg/careerPrestigeCatalog";
import { formatCompactRupiah, formatRupiah } from "../../../utils/currency";
import { tagOf } from "./careerContext";

export function formatPrestigeOverviewMessage(sender: string, info: PrestigeOverview): string {
  return [
    "╭─〔 STATUS PRESTIGE 〕─╮",
    `│ Pemain   : ${tagOf(sender)}`,
    `│ Bintang  : *★${String(info.prestige)} / ★${String(info.maxPrestige)}*`,
    `│ Boost    : *+${String(info.currentBoostPercent)}%* Uang & XP`,
    `│ Level    : Lv.${String(info.playerLevel)} (Min Lv.${String(PRESTIGE_MIN_PLAYER_LEVEL)})`,
    "╰──────────────────────╯",
    "",
    ...(info.nextCost
      ? [
          `*Target Prestige ★${String(info.prestige + 1)}:*`,
          `  ├ Biaya : *${formatCompactRupiah(info.nextCost)}*`,
          `  └ Bonus : +${String(PRESTIGE_BONUS_PERCENT_PER_STAR)}% permanen, +${String(PRESTIGE_REWARD_LIMIT)} Limit, +${String(PRESTIGE_REWARD_POINTS)} Poin`,
          "",
          "*Naik Bintang:* `.rebirth`",
        ]
      : ["*PRESTIGE TERTINGGI TERCAPAI!*"]),
  ].join("\n");
}

export function formatRebirthCaption(sender: string, res: RebirthResult): string {
  return [
    "*── [ REBIRTH PRESTIGE SUKSES! ] ──*",
    `${tagOf(sender)} menembus *PRESTIGE ★${String(res.newPrestige)}*!`,
    `Boost Permanen : *+${String(res.newBoostPercent)}%* Uang & XP`,
    `Hadiah Langsung: +${String(res.limitBonus)} Limit | +${String(res.pointsBonus)} Poin`,
    `Biaya Rebirth  : -${formatRupiah(res.costPaid)}`,
    `Dompet         : ${formatRupiah(res.currentMoney)}`,
  ].join("\n");
}

export function formatTopPrestigeMessage(rows: readonly TopPrestigeEntry[]): string {
  const lines = rows.map(
    (r, idx) =>
      `${String(idx + 1)}. ${tagOf(r.userJid)} — *★${String(r.prestige)}* (Lv.${String(r.level)})`,
  );
  return ["*── [ TOP PRESTIGE GRUP ] ──*", "", ...lines].join("\n");
}
