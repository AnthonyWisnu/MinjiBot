import { PET_EGG_CATALOG } from "../../../services/rpg/rpgCatalog";
import {
  MAX_PET_LEVEL,
  MAX_PET_STAGE,
  type PetCareResult,
  type PetEggHatchResult,
  type PetEvolutionOverviewResult,
  type PetEvolutionResult,
} from "../../../services/rpg/rpgInfinite.service";
import { formatCompactRupiah, formatRupiah } from "../../../utils/currency";
import { uiBoldField, uiDivider, uiField, uiHeader, uiQuickNav } from "../../../utils/mobileUi";
import { formatItemList, tagOf } from "./rpgInfiniteContext";

export function formatEggCatalogMessage(): string {
  const lines = PET_EGG_CATALOG.map((e, idx) => {
    const pool = e.pool.map((p) => `${p.pet} ${String(p.weight)}%`).join(" · ");
    return `${String(idx + 1)}. *${e.label}* (${e.id}) · *${formatCompactRupiah(e.price)}* (Min Lv.${String(e.minLevel)})\n   Peluang: ${pool}`;
  });
  return [
    uiHeader("PENETASAN TELUR PET"),
    `100% menetas. Duplikat memberi EXP Pet (Maks Lv.${String(MAX_PET_LEVEL)}).`,
    uiDivider(),
    lines.join("\n\n"),
    uiQuickNav([".telurpet <biasa|langka|mitos>", ".kandang"]),
  ].join("\n");
}

export function formatEggHatchResult(sender: string, res: PetEggHatchResult): string {
  const outcomeLine =
    res.outcome === "unlocked"
      ? `Pet Baru: *${res.petLabel}* (Lv.1) masuk kandang.`
      : res.outcome === "leveled_up"
        ? res.newLevel > res.oldLevel
          ? `Pet Duplikat: *${res.petLabel}* naik Lv.${String(res.oldLevel)} -> *Lv.${String(res.newLevel)}*.`
          : `Pet Duplikat: *${res.petLabel}* mendapat tambahan EXP (Lv.${String(res.newLevel)}).`
        : `Pet Maksimal (Lv.${String(MAX_PET_LEVEL)}). Kompensasi: *${formatItemList(res.bonusItems)}*`;
  return [
    uiHeader("TELUR PET MENETAS"),
    uiField("Pemilik", tagOf(sender)),
    uiField("Telur", `*${res.eggLabel}* (-${formatRupiah(res.pricePaid)})`),
    uiField("Hasil", outcomeLine),
    uiField("Bonus XP", `+${String(res.xpGained)} XP`),
    uiBoldField("Dompet", formatRupiah(res.currentMoney)),
  ].join("\n");
}

export function formatPetCareResult(res: PetCareResult): string {
  const expSuffix =
    res.newLevel >= MAX_PET_LEVEL
      ? `MAX${res.expGained > 0 ? ` (+${res.expGained.toLocaleString("id-ID")} EXP)` : ""}`
      : `EXP ${res.exp.toLocaleString("id-ID")}/${res.neededExp.toLocaleString("id-ID")}${res.expGained > 0 ? ` (+${res.expGained.toLocaleString("id-ID")})` : ""}`;
  const levelDelta = res.newLevel - res.oldLevel;
  const levelNote =
    levelDelta > 0
      ? `Lv.${String(res.oldLevel)} -> *Lv.${String(res.newLevel)}* (+${String(levelDelta)} Lv · ${expSuffix})`
      : `Lv.${String(res.newLevel)}/${String(MAX_PET_LEVEL)} (${expSuffix})`;
  const supplyLabel = res.mode === "feed" ? "Pakan Pet" : "Ramuan Kuat Pet";
  const usageNote = `${String(res.usedCount)}x ${supplyLabel}${res.stoppedAtMax ? ` (berhenti di Lv.${String(MAX_PET_LEVEL)} MAX)` : ""}`;
  return [
    uiHeader(res.mode === "feed" ? "BERI MAKAN PET" : "RAMUAN KUAT PET"),
    uiBoldField("Pet", res.petLabel),
    uiField("Pemakaian", usageNote),
    uiField("Status", levelNote),
    uiField("Kenyang", `${String(res.hunger)}% · Sisa Stok: ${String(res.remainingSupply)}`),
    ...(res.readyEvoName
      ? [`Siap evolusi! Ketik *.evolusi ${res.pet}* untuk berubah menjadi *${res.readyEvoName}*.`]
      : []),
  ].join("\n");
}

export function formatEvolutionOverview(sender: string, ov: PetEvolutionOverviewResult): string {
  const blocks = ov.entries.map((e, idx) => {
    const header = e.owned
      ? `${String(idx + 1)}. *${e.currentName}* (${e.id}) · Lv.${String(e.level)} · Stage ${String(e.stage)}/${String(MAX_PET_STAGE)} · Power ${String(e.currentPower)}`
      : `${String(idx + 1)}. *${e.currentName}* (${e.id}) · Belum dimiliki`;
    const pathLine = `   Jalur: ${e.stages.map((s) => `${s.name} (Lv.${String(s.minPetLevel)})`).join(" -> ")}`;
    const perkLine = `   Perk: ${e.perkTitle} (${e.currentPerk})`;
    const nextLine = e.nextStage
      ? `   Berikutnya: *${e.nextStage.name}* · Lv.${String(e.nextStage.minPetLevel)} · ${formatCompactRupiah(e.nextStage.costMoney)} + ${formatItemList(e.nextStage.materials)} ${e.nextStage.readyAllRequirements ? "[SIAP]" : e.nextStage.readyByLevel ? "[Bahan/Uang Kurang]" : ""}`
      : `   Berikutnya: Maksimal (Stage ${String(MAX_PET_STAGE)} Celestial)`;
    return [header, pathLine, perkLine, nextLine].join("\n");
  });
  return [
    uiHeader("EVOLUSI PET MANUAL"),
    `Pemilik: ${tagOf(sender)} · Dompet: ${formatCompactRupiah(ov.moneyBalance)}`,
    `Batas: Lv.${String(MAX_PET_LEVEL)} (${String(MAX_PET_STAGE)} Tahap Evo)`,
    uiDivider(),
    blocks.join("\n\n"),
    uiQuickNav([".evolusi <pet>", ".kandang"]),
  ].join("\n");
}

export function formatEvolutionResult(sender: string, res: PetEvolutionResult): string {
  return [
    uiHeader("EVOLUSI PET BERHASIL"),
    `${tagOf(sender)} mengevolusikan pet andalannya.`,
    uiField("Transformasi", `*${res.oldName}* -> *${res.newName}*`),
    uiField("Stage", `${String(res.oldStage)} -> *${String(res.newStage)}/${String(MAX_PET_STAGE)}* (Lv.${String(res.petLevel)})`),
    uiField("Power Pet", `${String(res.oldPower)} -> *${String(res.newPower)}*`),
    uiField("Perk Aktif", `*${res.perkTitle}* (${res.perkSummary})`),
    uiField("Biaya", `-${formatRupiah(res.moneySpent)} · ${formatItemList(res.materialsSpent)}`),
    uiField("Bonus XP", `+${String(res.xpGained)} XP`),
    uiBoldField("Dompet", formatRupiah(res.currentMoney)),
  ].join("\n");
}
