import type { DungeonRunResult } from "../../../services/rpg/rpgGroupInteraction.service";
import {
  type BossFightResult,
  GLOBAL_BOSS_RECOVERY_MS,
  type SoloBossOverviewResult,
} from "../../../services/rpg/rpgInfinite.service";
import { formatRemainingDuration, formatRupiah } from "../../../utils/currency";
import { uiBullet, uiDivider, uiField, uiHeader, uiQuickNav } from "../../../utils/mobileUi";
import { formatItemList, tagOf } from "./rpgInfiniteContext";

export function formatSoloBossOverviewMessage(sender: string, overview: SoloBossOverviewResult): string {
  const lines = overview.bosses.map((b) => {
    const cdText = b.remainingMs > 0 ? `CD ${formatRemainingDuration(b.remainingMs)}` : "Siap";
    const statusTag = b.eligible ? "[TERBUKA]" : "[TERKUNCI]";
    const reqText = b.requirementsLabel
      ? `\n  • Syarat: ${b.requirementsLabel} ${statusTag}`
      : b.minGearLevel
        ? `\n  • Syarat: Gear Lv.${String(b.minGearLevel)}+ ${statusTag}`
        : "";
    return `${uiBullet(`*${b.command}* (${b.bossName})`)}\n  • Power: ${b.powerRange} · CD ${b.cooldownLabel} · ${cdText}${reqText}`;
  });
  return [
    uiHeader("ARENA SOLO BOSS RPG V3"),
    uiField("Penantang", tagOf(sender)),
    `Power: *${String(overview.playerPower)}* · Sword Lv.${String(overview.swordLevel)} · Armor Lv.${String(overview.armorLevel)}`,
    uiField("Jeda Antar Boss", `*${formatRemainingDuration(GLOBAL_BOSS_RECOVERY_MS)}*`),
    uiDivider(),
    lines.join("\n\n"),
    uiQuickNav([".fightkucing", ".fightnaga", ".fightwarden", ".fightsovereign"]),
  ].join("\n");
}

export function formatBossFightResultMessage(sender: string, res: BossFightResult): string {
  const alerts: string[] = [];
  if (res.evolved && res.evolvedFrom) alerts.push(`BOSS EVOLVED! ${res.evolvedFrom} berevolusi menjadi *${res.bossName}*!`);
  else if (res.autoWon) alerts.push(`AUTO-WIN! Gear kamu menaklukkan *${res.bossName}* seketika!`);

  if (!res.won) {
    const tip =
      res.swordDurabilityAfter <= 20 || res.armorDurabilityAfter <= 20
        ? "Durability alat menipis! Segera .repair all agar bonus ATK/DEF aktif."
        : "Tips: Upgrade gear, makan hidangan (.makan), atau atur pet (.pilihpet) sebelum menantang ulang.";
    return [
      "*[ KALAH LAWAN BOSS ]*",
      ...alerts,
      `${tagOf(sender)} kalah melawan *${res.bossName}*!`,
      `Power: ${String(res.playerPower)} vs Boss ${String(res.bossPower)}`,
      `HP Berkurang: -${String(res.hpLost)} (Sisa ${String(res.hpAfter)}/100)`,
      ...(res.enchantNote ? [`Proteksi: ${res.enchantNote}`] : []),
      `Durability: Sword ${String(res.swordDurabilityAfter)}% | Armor ${String(res.armorDurabilityAfter)}%`,
      `XP Hiburan: +${String(res.xpGained)} XP`,
      tip,
    ].join("\n");
  }

  const matLine = res.materialsGained && Object.keys(res.materialsGained).length > 0
    ? [`Material: ${formatItemList(res.materialsGained)}`] : [];
  return [
    "*[ BOSS DIKALAHKAN ]*",
    ...alerts,
    `${tagOf(sender)} menumbangkan *${res.bossName}*!`,
    `Power: ${String(res.playerPower)} vs Boss ${String(res.bossPower)}`,
    ...(res.perkNote ? [`Perk Pet: ${res.perkNote}`] : []),
    ...(res.enchantNote ? [`Enchant: ${res.enchantNote}`] : []),
    `Hadiah Uang: +${formatRupiah(res.moneyGained)} | XP: +${String(res.xpGained)} XP`,
    `Bonus Peti: ${res.crateGained ? `1x ${res.crateGained} crate` : "Tidak drop"}`,
    ...matLine,
    ...(res.petDropped ? [`RARE DROP! Pet *${res.petDisplayName}* kini Lv.${String(res.petNewLevel)}!`] : []),
    `Sisa HP: ${String(res.hpAfter)}/100 | Sword ${String(res.swordDurabilityAfter)}% | Armor ${String(res.armorDurabilityAfter)}%`,
    ...(res.swordDurabilityAfter <= 20 || res.armorDurabilityAfter <= 20 ? ["Peringatan: Alat mulai aus, segera .repair all!"] : []),
    `Dompet: ${formatRupiah(res.currentMoney)}`,
  ].join("\n");
}

export function formatDungeonRaidMessage(res: DungeonRunResult): string {
  const memberLines = res.members.map((m) => {
    if (!res.won) return `- ${tagOf(m.userJid)}: +${String(m.xpGained)} XP | HP -${String(m.hpLost)} (${String(m.hpAfter)}/100)`;
    const lootItems = Object.keys(m.itemsGained).length > 0 ? formatItemList(m.itemsGained) : null;
    const base = `- ${tagOf(m.userJid)}: +${formatRupiah(m.moneyGained)} | +${String(m.xpGained)} XP | ${m.crateGained ? `1x ${m.crateGained}` : "-"} | HP ${String(m.hpAfter)}/100`;
    return lootItems ? `${base} (Drop: ${lootItems})` : base;
  });
  return [
    res.won ? "*[ DUNGEON CLEARED ]*" : "*[ RAID DUNGEON GAGAL ]*",
    ...(res.berserk ? ["MODE BERSERK! Boss murka (+Loot 2x, Peti Mythic & Drop Langka!)"] : []),
    `Boss: *${res.bossName}* | Power: Tim ${String(res.teamPower)} vs Boss ${String(res.bossPower)}`,
    "",
    ...memberLines,
  ].join("\n");
}
