import {
  type SkillOverviewResult,
  type SkillResetResult,
  type SkillUpgradeResult,
  SKILL_RESET_COST,
  SKILL_SPECS,
} from "../../../services/rpg/raidFarmBuffBounty.service";
import { MAX_SKILL_STAT, SKILL_KEYS } from "../../../services/rpg/rpgState";
import { formatCompactRupiah, formatRupiah } from "../../../utils/currency";
import { uiBoldField, uiBullet, uiDivider, uiField, uiHeader, uiQuickNav, uiSection } from "../../../utils/mobileUi";

export function formatSkillOverviewMessage(info: SkillOverviewResult): string {
  const lines = SKILL_KEYS.map((key) => {
    const spec = SKILL_SPECS[key];
    return `${uiBullet(`*${key.toUpperCase()}* (${key}): *${String(info.skills[key])}/${String(MAX_SKILL_STAT)}*`)}\n  • ${spec.effect}`;
  });

  return [
    uiHeader("SKILL TREE KARAKTER"),
    `Level: Lv.${String(info.level)} (+2 SP/level · Lv.1-75 = 1 SP, Lv.76-150 = 2 SP)`,
    `Sisa: *${String(info.freeSkillPoints)} SP* (${String(info.spentSkillPoints)}/${String(info.totalSkillPoints)} terpakai)`,
    uiBoldField("Power", info.combatPower.toLocaleString("id-ID")),
    uiDivider(),
    uiSection("Atribut Karakter"),
    lines.join("\n\n"),
    uiQuickNav([".upskill <str|agi|luk|int|cha> [jml]", `.resetskill (${formatCompactRupiah(SKILL_RESET_COST)})`]),
  ].join("\n");
}

export function formatUpSkillMessage(res: SkillUpgradeResult): string {
  return [
    uiHeader("UPGRADE SKILL BERHASIL"),
    uiBoldField("Stat", `${res.statLabel} (+${String(res.added)})`),
    uiBoldField("Level Stat", `${String(res.newStatValue)} / ${String(MAX_SKILL_STAT)}`),
    uiField("Sisa SP", String(res.freeSkillPoints)),
    uiBoldField("Combat Power", res.combatPower.toLocaleString("id-ID")),
    uiQuickNav([".skill", ".upskill", ".fight"]),
  ].join("\n");
}

export function formatResetSkillMessage(res: SkillResetResult): string {
  return [
    uiHeader("RESET SKILL TREE"),
    uiField("Biaya", `-${formatRupiah(res.costPaid)}`),
    uiBoldField("SP Dikembalikan", `+${String(res.refundedPoints)} Skill Points`),
    uiField("Dompet", formatRupiah(res.currentMoney)),
    "",
    "Alokasikan ulang stat kamu lewat .upskill <str|agi|luk|int|cha> [jumlah].",
  ].join("\n");
}
