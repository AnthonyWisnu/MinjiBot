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
import { uiBoldField, uiBullet, uiField, uiHeader, uiQuickNav, uiSection } from "../../../utils/mobileUi";
import { tagOf } from "./careerContext";

export function formatPrestigeOverviewMessage(sender: string, info: PrestigeOverview): string {
  return [
    uiHeader("STATUS PRESTIGE"),
    uiField("Pemain", tagOf(sender)),
    uiBoldField("Prestige", `Bintang ${String(info.prestige)} / ${String(info.maxPrestige)}`),
    uiBoldField("Boost", `+${String(info.currentBoostPercent)}% XP Musiman`),
    uiField("Level", `Lv.${String(info.playerLevel)} (Min Lv.${String(PRESTIGE_MIN_PLAYER_LEVEL)})`),
    "",
    ...(info.nextCost
      ? [
          uiSection(`Target Prestige Bintang ${String(info.prestige + 1)}`),
          uiBullet(`Biaya: *${formatCompactRupiah(info.nextCost)}*`),
          uiBullet(
            `Bonus: +${String(PRESTIGE_BONUS_PERCENT_PER_STAR)}% XP musiman (+Legacy Star), +${String(PRESTIGE_REWARD_LIMIT)} Limit, +${String(PRESTIGE_REWARD_POINTS)} Poin`,
          ),
          "",
          uiQuickNav([".rebirth"]),
        ]
      : [uiSection("Prestige Tertinggi Tercapai")]),
  ].join("\n");
}

export function formatRebirthCaption(sender: string, res: RebirthResult): string {
  return [
    uiHeader("REBIRTH PRESTIGE SUKSES"),
    `${tagOf(sender)} menembus *PRESTIGE BINTANG ${String(res.newPrestige)}*.`,
    uiBoldField("Boost Musiman", `+${String(res.newBoostPercent)}% XP (+Legacy Star permanen)`),
    uiField("Hadiah Langsung", `+${String(res.limitBonus)} Limit · +${String(res.pointsBonus)} Poin`),
    uiField("Biaya Rebirth", `-${formatRupiah(res.costPaid)}`),
    uiField("Dompet", formatRupiah(res.currentMoney)),
  ].join("\n");
}

export function formatTopPrestigeMessage(rows: readonly TopPrestigeEntry[]): string {
  const lines = rows.map(
    (r, idx) => `${String(idx + 1)}. ${tagOf(r.userJid)}: *Bintang ${String(r.prestige)}* (Lv.${String(r.level)})`,
  );
  return [uiHeader("TOP PRESTIGE GRUP"), "", ...lines].join("\n");
}
