import {
  type SkillOverviewResult,
  type SkillResetResult,
  type SkillUpgradeResult,
  SKILL_RESET_COST,
  SKILL_SPECS,
} from "../../../services/rpg/raidFarmBuffBounty.service";
import { MAX_SKILL_STAT, SKILL_KEYS } from "../../../services/rpg/rpgState";
import { formatCompactRupiah, formatRupiah } from "../../../utils/currency";

export function formatSkillOverviewMessage(info: SkillOverviewResult): string {
  const lines = SKILL_KEYS.map((key) => {
    const spec = SKILL_SPECS[key];
    return [
      `• *${key.toUpperCase()}* (\`${key}\`) - *${String(info.skills[key])}/${String(MAX_SKILL_STAT)}*`,
      `  └ ${spec.effect}`,
    ].join("\n");
  });

  return [
    "*[ SKILL TREE KARAKTER ]*",
    `Level: Lv.${String(info.level)} (+2 SP/level | Lv.1-75 = 1 SP, Lv.76-150 = 2 SP)`,
    `Sisa: *${String(info.freeSkillPoints)} SP* (${String(info.spentSkillPoints)}/${String(info.totalSkillPoints)} terpakai)`,
    `Power: *${info.combatPower.toLocaleString("id-ID")}*`,
    "",
    "*Atribut Karakter:*",
    ...lines,
    "",
    "Upgrade: .upskill <str|agi|luk|int|cha> [jml]",
    `Reset: .resetskill (biaya ${formatCompactRupiah(SKILL_RESET_COST)})`,
  ].join("\n");
}

export function formatUpSkillMessage(res: SkillUpgradeResult): string {
  return [
    "*── [ UPGRADE SKILL BERHASIL ] ──*",
    `Stat         : *${res.statLabel}* (+${String(res.added)})`,
    `Level Stat   : *${String(res.newStatValue)} / ${String(MAX_SKILL_STAT)}*`,
    `Sisa SP      : ${String(res.freeSkillPoints)}`,
    `Combat Power : *${res.combatPower.toLocaleString("id-ID")}*`,
  ].join("\n");
}

export function formatResetSkillMessage(res: SkillResetResult): string {
  return [
    "*── [ RESET SKILL TREE ] ──*",
    `Biaya         : -${formatRupiah(res.costPaid)}`,
    `SP Dikembali  : *+${String(res.refundedPoints)} Skill Points*`,
    `Saldo Dompet  : ${formatRupiah(res.currentMoney)}`,
    "",
    "Alokasikan ulang stat kamu lewat *.upskill <str|agi|luk|int|cha> [jumlah]*!",
  ].join("\n");
}
