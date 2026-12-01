import { TOOL_SPECS } from "../../../services/rpg/rpgCatalog";
import {
  type EnchantOverviewResult,
  type EnchantToolResult,
  ENCHANT_MIN_TOOL_LEVEL,
  MAX_TOOL_LEVEL,
  type ToolCraftBatchResult,
  type ToolRepairResult,
  type ToolUpgradeBatchResult,
} from "../../../services/rpg/rpgInfinite.service";
import { formatCompactRupiah, formatRupiah } from "../../../utils/currency";
import { formatItemList, tagOf } from "./rpgInfiniteContext";

export function formatForgeCatalogMessage(mode: "craft" | "upgrade"): string {
  const cards = Object.values(TOOL_SPECS).map((s, idx) => {
    const mats = Object.entries(mode === "craft" ? s.craftMaterials : s.upgradeMaterials)
      .map(([k, v]) => `${String(v)} ${k}`).join(", ");
    const price = mode === "craft" ? s.craftCostMoney : s.upgradeMoneyPerLevel;
    const costText = mode === "upgrade" ? `*${formatCompactRupiah(price)}* x Lv` : `*${formatCompactRupiah(price)}*`;
    return `*${String(idx + 1)}. ${s.label}* (${s.id})\n  Bahan: ${mats} | Biaya: ${costText}\n  Efek: ${s.bonusDesc}`;
  });
  return [
    mode === "craft" ? "*[ BENGKEL CRAFT ALAT ]*" : `*[ UPGRADE ALAT RPG (MAKS LV.${String(MAX_TOOL_LEVEL)}) ]*`,
    ...cards,
    "",
    mode === "craft"
      ? "Perintah: .craft <kode|all> (contoh: .craft sword | .craft all)"
      : `Perintah: .upgrade <kode> [jml|max] (Lv.${String(ENCHANT_MIN_TOOL_LEVEL)}+ bisa .enchant; Lv.40+ bisa Divine)`,
  ].join("\n");
}

export function formatCraftResultMessage(res: ToolCraftBatchResult): string {
  if (res.crafted.length === 1 && res.crafted[0]) {
    const s = res.crafted[0];
    return [
      "*[ CRAFT BERHASIL ]*",
      `Alat: *${s.toolLabel}* -> Lv.${String(s.newLevel)} (Durability 100%)`,
      `Biaya: ${formatRupiah(res.totalMoneySpent)} | Bonus XP: +${String(res.xpGained)} XP`,
      `Dompet: ${formatRupiah(res.currentMoney)}`,
    ].join("\n");
  }
  const lines = res.crafted.map((c) => `- *${c.toolLabel}* -> Lv.${String(c.newLevel)} (${formatCompactRupiah(c.moneySpent)})`);
  return [
    "*[ CRAFT SEMUA ALAT BERHASIL ]*",
    ...lines,
    `Total Biaya: -${formatRupiah(res.totalMoneySpent)} | Bahan: ${formatItemList(res.materialsUsed)}`,
    `Bonus XP: +${String(res.xpGained)} XP | Dompet: ${formatRupiah(res.currentMoney)}`,
  ].join("\n");
}

export function formatUpgradeResultMessage(res: ToolUpgradeBatchResult): string {
  if (res.levelsGained === 1) {
    return [
      "*[ UPGRADE BERHASIL ]*",
      `Alat: *${res.toolLabel}* -> Lv.${String(res.newLevel)} (Durability ${String(res.durability)}%)`,
      `Biaya: ${formatRupiah(res.totalMoneySpent)} | Bonus XP: +${String(res.xpGained)} XP`,
      `Dompet: ${formatRupiah(res.currentMoney)}`,
    ].join("\n");
  }
  const stopNote =
    res.stoppedReason === "max_level"
      ? ` (MAX Lv.${String(MAX_TOOL_LEVEL)})`
      : res.stoppedReason === "insufficient_resources" ? " (berhenti di batas uang/bahan)" : "";
  return [
    "*[ BATCH UPGRADE ALAT ]*",
    `Alat: *${res.toolLabel}* Lv.${String(res.oldLevel)} -> *Lv.${String(res.newLevel)}* (+${String(res.levelsGained)} Lv)${stopNote}`,
    `Durability: ${String(res.durability)}% | Total Biaya: -${formatRupiah(res.totalMoneySpent)}`,
    `Bahan Pakai: ${formatItemList(res.materialsUsed)}`,
    `Bonus XP: +${String(res.xpGained)} XP | Dompet: ${formatRupiah(res.currentMoney)}`,
  ].join("\n");
}

export function formatRepairResultMessage(res: ToolRepairResult): string {
  const lines = res.repaired.map(
    (e) => `- *${e.toolLabel}* Lv.${String(e.level)}: ${String(e.durabilityBefore)}% -> *${String(e.durabilityAfter)}%* (${formatRupiah(e.moneyCost)}, ${formatItemList(e.materialsUsed)})`,
  );
  return [
    "*[ BENGKEL PERBAIKAN ALAT ]*",
    ...lines,
    `Total Biaya: -${formatRupiah(res.totalMoneyCost)} | Bahan: ${formatItemList(res.totalMaterialsUsed)}`,
    `Dompet: ${formatRupiah(res.currentMoney)}`,
  ].join("\n");
}

export function formatEnchantOverviewMessage(ov: EnchantOverviewResult): string {
  const blocks = ov.tools.map((t, idx) => {
    const status =
      t.level <= 0 ? "Belum dimiliki" : t.eligible ? `Siap Tempa (Lv.${String(t.level)})` : `Kurang Lv.${String(ov.minToolLevel)}`;
    const cur = t.currentEnchantTag ? `Enchant aktif: *${t.currentEnchantTag}* (${t.currentEnchantEffect ?? "-"})` : "Enchant aktif: Belum ada";
    const pool = t.availableEnchants.map((e) => e.name).join(" / ");
    return `*${String(idx + 1)}. ${t.label}* (${t.id}) - ${status}\n  ${cur}\n  Pool (16 total across 4 tools): ${pool}`;
  });
  return [
    "*[ TEMPA ENCHANT ALAT V3 ]*",
    `Syarat: Alat min *Lv.${String(ov.minToolLevel)}* (Tier Divine butuh min *Lv.${String(ov.divineMinToolLevel)}*)`,
    `Biaya: *${formatCompactRupiah(ov.costMoney)}* + ${formatItemList(ov.materials)} | Dompet: ${formatCompactRupiah(ov.moneyBalance)}`,
    `Batu Tempa Alkemis: ${String(ov.forgeStoneCount)} pcs | Pity Divine: *${String(ov.pityCount)}/${String(ov.pityThreshold)}*`,
    "",
    ...blocks,
    "",
    "Peluang Normal: Rare 50% | Epic 32% | Mythic 14% | Divine 4% (Lv.40+)",
    `Peluang Batu Tempa (.enchant <alat> batu): Rare 15% | Epic 40% | Mythic 31% | Divine 14% (Pity ke-${String(ov.pityThreshold)} = 100% Divine)`,
    "Cara tempa: .enchant <sword|armor|pickaxe|fishingrod> [batu]",
  ].join("\n");
}

export function formatEnchantRollResult(sender: string, res: EnchantToolResult): string {
  return [
    "*[ TEMPA ENCHANT BERHASIL ]*",
    `${tagOf(sender)} menempakan aura sihir ke *${res.toolLabel}* (Lv.${String(res.toolLevel)})!`,
    ...(res.usedForgeStone ? ["Katalis: Batu Tempa Alkemis"] : []),
    ...(res.pityTriggered ? ["Pity Divine Aktif: Jaminan Tier Divine ke-10 terpenuhi!"] : []),
    ...(res.previousEnchantTag ? [`Sebelumnya: ${res.previousEnchantTag}`] : []),
    `Enchant: *${res.tag}* (${res.tierLabel})`,
    `Efek: ${res.effect}`,
    `Pity Counter: ${String(res.pityCountAfter)}/10`,
    `Biaya: -${formatRupiah(res.moneySpent)} | ${formatItemList(res.materialsSpent)} | +${String(res.xpGained)} XP`,
    `Dompet: ${formatRupiah(res.currentMoney)}`,
  ].join("\n");
}
