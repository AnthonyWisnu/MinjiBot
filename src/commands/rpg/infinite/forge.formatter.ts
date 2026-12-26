import { getToolUpgradeRequirements, TOOL_SPECS } from "../../../services/rpg/rpgCatalog";
import {
  type EnchantOverviewResult,
  type EnchantToolResult,
  ENCHANT_MIN_TOOL_LEVEL,
  type InventorySnapshot,
  MAX_TOOL_LEVEL,
  type ToolCraftBatchResult,
  type ToolRepairResult,
  type ToolUpgradeBatchResult,
} from "../../../services/rpg/rpgInfinite.service";
import { formatCompactRupiah, formatRupiah } from "../../../utils/currency";
import { uiBoldField, uiBullet, uiDivider, uiField, uiHeader, uiQuickNav } from "../../../utils/mobileUi";
import { formatItemList, tagOf } from "./rpgInfiniteContext";

export function formatForgeCatalogMessage(
  mode: "craft" | "upgrade",
  playerTools?: InventorySnapshot["tools"],
): string {
  const byId = new Map(playerTools?.map((t) => [t.id, t]) ?? []);
  const cards = Object.values(TOOL_SPECS).map((s, idx) => {
    if (mode === "craft") {
      const mats = Object.entries(s.craftMaterials).map(([k, v]) => `${String(v)} ${k}`).join(", ");
      return `*${String(idx + 1)}. ${s.label}* (${s.id})\n  Bahan: ${mats}\n  Biaya: *${formatCompactRupiah(s.craftCostMoney)}*\n  Efek: ${s.bonusDesc}`;
    }
    const owned = byId.get(s.id);
    const curLv = owned?.level ?? 0;
    if (curLv >= MAX_TOOL_LEVEL) {
      return `*${String(idx + 1)}. ${s.label}* (${s.id}) · Lv.${String(curLv)} [MAX]\n  Efek: ${s.bonusDesc}`;
    }
    const targetLv = curLv > 0 ? curLv + 1 : 2;
    const nextReq = getToolUpgradeRequirements(s.id, targetLv);
    const mats = formatItemList(nextReq.materials);
    const lvLabel = curLv > 0 ? `Lv.${String(curLv)} -> Lv.${String(targetLv)}` : "Belum punya (Lv.1->2)";
    return `*${String(idx + 1)}. ${s.label}* (${s.id}) · ${lvLabel}\n  Lv.${String(targetLv)}: *${formatCompactRupiah(nextReq.moneyCost)}* + ${mats}\n  Efek: ${s.bonusDesc}`;
  });
  return [
    uiHeader(mode === "craft" ? "BENGKEL CRAFT ALAT" : `UPGRADE ALAT RPG (MAKS LV.${String(MAX_TOOL_LEVEL)})`),
    cards.join("\n\n"),
    uiQuickNav([
      mode === "craft"
        ? ".craft <kode|all> (.craft sword)"
        : `.upgrade <kode> [jml|max] (Lv.${String(ENCHANT_MIN_TOOL_LEVEL)}+ .enchant)`,
    ]),
  ].join("\n");
}

export function formatCraftResultMessage(res: ToolCraftBatchResult): string {
  if (res.crafted.length === 1 && res.crafted[0]) {
    const s = res.crafted[0];
    return [
      uiHeader("CRAFT BERHASIL"),
      uiBoldField("Alat", `${s.toolLabel} -> Lv.${String(s.newLevel)} (Ketahanan 100%)`),
      uiField("Biaya", `${formatRupiah(res.totalMoneySpent)} · +${String(res.xpGained)} XP`),
      uiField("Dompet", formatRupiah(res.currentMoney)),
    ].join("\n");
  }
  const lines = res.crafted.map((c) =>
    uiBullet(`*${c.toolLabel}* -> Lv.${String(c.newLevel)} (${formatCompactRupiah(c.moneySpent)})`),
  );
  return [
    uiHeader("CRAFT SEMUA ALAT BERHASIL"),
    ...lines,
    uiDivider(),
    uiField("Total Biaya", `-${formatRupiah(res.totalMoneySpent)}`),
    uiField("Bahan", formatItemList(res.materialsUsed)),
    uiField("Bonus XP", `+${String(res.xpGained)} XP`),
    uiField("Dompet", formatRupiah(res.currentMoney)),
  ].join("\n");
}

export function formatUpgradeResultMessage(res: ToolUpgradeBatchResult): string {
  if (res.levelsGained === 1) {
    return [
      uiHeader("UPGRADE BERHASIL"),
      uiBoldField("Alat", `${res.toolLabel} -> Lv.${String(res.newLevel)} (Ketahanan ${String(res.durability)}%)`),
      uiField("Biaya", `${formatRupiah(res.totalMoneySpent)} · +${String(res.xpGained)} XP`),
      uiField("Dompet", formatRupiah(res.currentMoney)),
    ].join("\n");
  }
  const stopNote =
    res.stoppedReason === "max_level"
      ? ` (MAX Lv.${String(MAX_TOOL_LEVEL)})`
      : res.stoppedReason === "insufficient_resources" ? " (berhenti di batas uang/bahan)" : "";
  return [
    uiHeader("UPGRADE ALAT MASSAL"),
    uiBoldField("Alat", `${res.toolLabel} Lv.${String(res.oldLevel)} -> Lv.${String(res.newLevel)} (+${String(res.levelsGained)} Lv)${stopNote}`),
    uiField("Ketahanan", `${String(res.durability)}%`),
    uiField("Total Biaya", `-${formatRupiah(res.totalMoneySpent)}`),
    uiField("Bahan Pakai", formatItemList(res.materialsUsed)),
    uiField("Bonus XP", `+${String(res.xpGained)} XP`),
    uiField("Dompet", formatRupiah(res.currentMoney)),
  ].join("\n");
}

export function formatRepairResultMessage(res: ToolRepairResult): string {
  const lines = res.repaired.map((e) =>
    uiBullet(
      `*${e.toolLabel}* Lv.${String(e.level)}: ${String(e.durabilityBefore)}% -> *${String(e.durabilityAfter)}%* (${formatRupiah(e.moneyCost)}, ${formatItemList(e.materialsUsed)})`,
    ),
  );
  return [
    uiHeader("BENGKEL PERBAIKAN ALAT"),
    ...lines,
    uiDivider(),
    uiField("Total Biaya", `-${formatRupiah(res.totalMoneyCost)}`),
    uiField("Bahan", formatItemList(res.totalMaterialsUsed)),
    uiField("Dompet", formatRupiah(res.currentMoney)),
  ].join("\n");
}

export function formatEnchantOverviewMessage(ov: EnchantOverviewResult): string {
  const blocks = ov.tools.map((t, idx) => {
    const status =
      t.level <= 0 ? "Belum dimiliki" : t.eligible ? `Siap Tempa (Lv.${String(t.level)})` : `Kurang Lv.${String(ov.minToolLevel)}`;
    const cur = t.currentEnchantTag ? `Enchant aktif: *${t.currentEnchantTag}* (${t.currentEnchantEffect ?? "-"})` : "Enchant aktif: Belum ada";
    const pool = t.availableEnchants.map((e) => e.name).join(" · ");
    return `*${String(idx + 1)}. ${t.label}* (${t.id}) · ${status}\n  ${cur}\n  Daftar: ${pool}`;
  });
  return [
    uiHeader("TEMPA ENCHANT ALAT"),
    uiField("Syarat", `Alat min *Lv.${String(ov.minToolLevel)}* (Tier Divine min *Lv.${String(ov.divineMinToolLevel)}*)`),
    uiField("Biaya", `*${formatCompactRupiah(ov.costMoney)}* + ${formatItemList(ov.materials)}`),
    uiField("Dompet", formatCompactRupiah(ov.moneyBalance)),
    uiField("Batu Tempa", `${String(ov.forgeStoneCount)} pcs · Jaminan Divine: *${String(ov.pityCount)}/${String(ov.pityThreshold)}*`),
    uiDivider(),
    blocks.join("\n\n"),
    uiDivider(),
    "Tempa Normal (+0,5 jaminan Lv.40+): Rare 50% · Epic 32% · Mythic 14% · Divine 4%",
    "Pakai Batu Tempa (*.enchant <alat> batu*): Rare 15% · Epic 40% · Mythic 31% · Divine 14% · Tier tidak turun · +1 jaminan",
    uiQuickNav([".enchant <sword|armor|pickaxe|fishingrod> [batu]"]),
  ].join("\n");
}

export function formatEnchantRollResult(sender: string, res: EnchantToolResult): string {
  return [
    uiHeader("TEMPA ENCHANT BERHASIL"),
    `${tagOf(sender)} menempa aura sihir ke *${res.toolLabel}* (Lv.${String(res.toolLevel)}).`,
    ...(res.usedForgeStone ? [uiField("Katalis", "Batu Tempa Alkemis")] : []),
    ...(res.pityTriggered ? [uiBoldField("Jaminan Divine", "Aktif! Tier Divine ke-10 terpenuhi!")] : []),
    ...(res.previousEnchantTag ? [uiField("Sebelumnya", res.previousEnchantTag)] : []),
    uiBoldField("Enchant", `${res.tag} (${res.tierLabel})`),
    uiField("Efek", res.effect),
    uiField("Jaminan Divine", `${String(res.pityCountAfter)}/10`),
    uiField("Biaya", `-${formatRupiah(res.moneySpent)} · ${formatItemList(res.materialsSpent)}`),
    uiField("Bonus XP", `+${String(res.xpGained)} XP`),
    uiField("Dompet", formatRupiah(res.currentMoney)),
  ].join("\n");
}
