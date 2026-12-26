import type { DungeonRunResult } from "../../../services/rpg/rpgGroupInteraction.service";
import {
  type BossFightResult,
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
    uiHeader("ARENA SOLO BOSS RPG"),
    uiField("Penantang", tagOf(sender)),
    `Power: *${String(overview.playerPower)}* · Sword Lv.${String(overview.swordLevel)} · Armor Lv.${String(overview.armorLevel)}`,
    uiField("Sistem Cooldown", "*Murni per-boss (tanpa jeda rehat)*"),
    uiDivider(),
    lines.join("\n\n"),
    uiQuickNav([".fightkucing", ".fightnaga", ".fightwarden", ".fightsovereign"]),
  ].join("\n");
}

export function formatBossFightResultMessage(sender: string, res: BossFightResult): string {
  const alerts: string[] = [];
  if (res.evolved && res.evolvedFrom) alerts.push(`BOSS BEREVALUASI! ${res.evolvedFrom} berubah menjadi *${res.bossName}*!`);
  else if (res.autoWon) alerts.push(`MENANG OTOMATIS! Perlengkapanmu menaklukkan *${res.bossName}* seketika!`);

  if (!res.won) {
    const tip =
      res.swordDurabilityAfter <= 20 || res.armorDurabilityAfter <= 20
        ? "_Ketahanan alat menipis! Segera *.repair all* agar bonus ATK/DEF aktif._"
        : "_Tips: Upgrade gear, makan hidangan (*.makan*), atau atur pet (*.pilihpet*) sebelum menantang ulang._";
    return [
      uiHeader("KALAH LAWAN BOSS"),
      ...alerts,
      `${tagOf(sender)} kalah melawan *${res.bossName}*.`,
      uiField("Power", `${String(res.playerPower)} vs Boss ${String(res.bossPower)}`),
      uiField("HP", `-${String(res.hpLost)} (Sisa ${String(res.hpAfter)}/100)`),
      ...(res.enchantNote ? [uiField("Proteksi", res.enchantNote)] : []),
      uiField("Ketahanan", `Sword ${String(res.swordDurabilityAfter)}% · Armor ${String(res.armorDurabilityAfter)}%`),
      uiField("XP Hiburan", `+${String(res.xpGained)} XP`),
      tip,
    ].join("\n");
  }

  const matLine = res.materialsGained && Object.keys(res.materialsGained).length > 0
    ? [uiField("Material", formatItemList(res.materialsGained))] : [];
  return [
    uiHeader("BOSS DIKALAHKAN"),
    ...alerts,
    `${tagOf(sender)} menumbangkan *${res.bossName}*!`,
    uiField("Power", `${String(res.playerPower)} vs Boss ${String(res.bossPower)}`),
    ...(res.perkNote ? [uiField("Perk Pet", res.perkNote)] : []),
    ...(res.enchantNote ? [uiField("Enchant", res.enchantNote)] : []),
    uiField("Hadiah", `*+${formatRupiah(res.moneyGained)}* · +${String(res.xpGained)} XP`),
    uiField("Bonus Peti", res.crateGained ? `1x peti ${res.crateGained}` : "Tidak drop"),
    ...matLine,
    ...(res.petDropped ? [uiField("Drop Langka", `Pet *${res.petDisplayName}* kini Lv.${String(res.petNewLevel)}!`)] : []),
    uiField("Status", `HP ${String(res.hpAfter)}/100 · Sword ${String(res.swordDurabilityAfter)}% · Armor ${String(res.armorDurabilityAfter)}%`),
    ...(res.swordDurabilityAfter <= 20 || res.armorDurabilityAfter <= 20 ? ["_Alat mulai aus, segera *.repair all*._"] : []),
    uiField("Dompet", formatRupiah(res.currentMoney)),
  ].join("\n");
}

export function formatDungeonRaidMessage(res: DungeonRunResult): string {
  const memberLines = res.members.map((m) => {
    if (!res.won) {
      return uiBullet(`${tagOf(m.userJid)}: +${String(m.xpGained)} XP · HP -${String(m.hpLost)} (${String(m.hpAfter)}/100)`);
    }
    const lootItems = Object.keys(m.itemsGained).length > 0 ? formatItemList(m.itemsGained) : null;
    const base = uiBullet(
      `${tagOf(m.userJid)}: *+${formatRupiah(m.moneyGained)}* · +${String(m.xpGained)} XP · ${m.crateGained ? `1x ${m.crateGained}` : "Tanpa peti"} · HP ${String(m.hpAfter)}/100`,
    );
    return lootItems ? `${base}\n  Drop: ${lootItems}` : base;
  });
  return [
    uiHeader(res.won ? "RAID DUNGEON BERHASIL" : "RAID DUNGEON GAGAL"),
    ...(res.berserk ? ["*MODE BERSERK!* Boss murka (+Loot 2x, Peti Mythic & Drop Langka!)"] : []),
    uiField("Boss", `*${res.bossName}*`),
    uiField("Power", `Tim ${String(res.teamPower)} vs Boss ${String(res.bossPower)}`),
    uiDivider(),
    ...memberLines,
  ].join("\n");
}
