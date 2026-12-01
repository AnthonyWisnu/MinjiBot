import { PET_EGG_CATALOG, PET_SHOP_CATALOG } from "../../../services/rpg/rpgCatalog";
import {
  type InventorySnapshot,
  MAX_PET_LEVEL,
  MAX_PET_STAGE,
  type PetPenSnapshot,
} from "../../../services/rpg/rpgInfinite.service";
import { formatCompactRupiah, formatRemainingDuration } from "../../../utils/currency";
import { tagOf } from "./rpgInfiniteContext";

export function formatInventoryMessage(sender: string, inv: InventorySnapshot): string {
  const ugdStatus = inv.ugdRemainingMs > 0 ? `UGD (${formatRemainingDuration(inv.ugdRemainingMs)})` : "Sehat";
  const toolLines = inv.tools.map((t) =>
    t.level > 0
      ? `- *${t.label}* (${t.id}): Lv.${String(t.level)} (Dur ${String(t.durability)}%)${t.enchantTag ? ` ${t.enchantTag}` : ""}`
      : `- ${t.label} (${t.id}): Belum punya`,
  );
  const ownedCrates = inv.crates.filter((c) => c.count > 0);
  const crateLines = ownedCrates.map((c) => `- ${c.id}: *${String(c.count)} peti*`);
  const itemLines = inv.items.map((item) => {
    const est = item.sellPrice * BigInt(item.count);
    return `- *${item.label}* (${item.id}): x${String(item.count)}${est > 0n ? ` (~${formatCompactRupiah(est)})` : ""}`;
  });
  return [
    "*[ TAS & STATUS RPG ]*",
    `Pemilik: ${tagOf(sender)}`,
    `Level: Lv.${String(inv.level)} | HP: ${String(inv.hp)}/${String(inv.maxHp)} | Status: ${ugdStatus}`,
    `Dompet: *${formatCompactRupiah(inv.moneyBalance)}*`,
    "",
    "*Peralatan:*",
    ...toolLines,
    "",
    "*Peti Gacha:*",
    ...(crateLines.length > 0 ? crateLines : ["Belum ada peti."]),
    "",
    "*Isi Tas:*",
    ...(itemLines.length > 0 ? itemLines : ["Tas masih kosong. Coba .adventure atau .nebang."]),
    "",
    "Perintah: .craft <alat> | .upgrade <alat> | .enchant <alat> | .open <peti>",
  ].join("\n");
}

export function formatKandangMessage(sender: string, pen: PetPenSnapshot): string {
  const ownedPets = pen.pets.filter((p) => p.level > 0);
  const lockedPets = pen.pets.filter((p) => p.level <= 0);
  const ownedLines =
    ownedPets.length > 0
      ? ownedPets.map((p, idx) => {
          const activeTag = pen.activePetId === p.id ? " [AKTIF]" : "";
          const stageTag = p.stage > 0 ? `Stage ${String(p.stage)}/${String(MAX_PET_STAGE)}` : "Base";
          const expText = p.level >= MAX_PET_LEVEL ? "MAX" : `${String(p.exp)}/${String(p.neededExp)}`;
          const hungerWarn = p.hunger < 20 ? " (Lemah <20%, perlu .feed)" : "";
          const evoLine = p.readyToEvolve
            ? `Siap evolusi ke *${p.nextEvoName ?? ""}* (.evolusi ${p.id})`
            : p.nextEvoName && p.nextEvoMinLevel
              ? `Evo berikut: *${p.nextEvoName}* (Lv.${String(p.nextEvoMinLevel)})`
              : `Evolusi Maksimal (Stage ${String(MAX_PET_STAGE)})`;
          return [
            `*${String(idx + 1)}. ${p.label}* (${p.id})${activeTag} - Lv.${String(p.level)}/${String(MAX_PET_LEVEL)}`,
            `  Power: ${String(p.power)} | ${stageTag} | EXP ${expText} | Kenyang ${String(p.hunger)}%${hungerWarn}`,
            `  Perk: ${p.perkTitle} (${p.perkSummary})`,
            `  ${evoLine}`,
          ].join("\n");
        })
      : ["Belum punya pet. Adopsi di .petshop atau .telurpet."];
  const expBox = pen.expedition
    ? pen.expedition.ready ? `*${pen.expedition.petLabel}* siap klaim!` : `${pen.expedition.petLabel} (${formatRemainingDuration(pen.expedition.remainingMs)})`
    : "Siap kirim";
  const syn = pen.corruptionSynergy;
  const synText = syn.ownedCount > 0
    ? `${String(syn.ownedCount)}/6 Pet (+${String(Math.round(syn.successRateBonus * 100))}% Anti-OTT, ${String(Math.round(syn.bonusTriggerChance * 100))}% Bonus)`
    : "0/6 Pet";

  return [
    "*[ KANDANG PET ]*",
    `Pemilik: ${tagOf(sender)} | Pet dimiliki: ${String(ownedPets.length)}/${String(pen.pets.length)}`,
    `Pet Aktif: ${pen.activePetId ?? "otomatis tertinggi"} (.pilihpet <nama>)`,
    `Sindikat Korupsi: ${synText}`,
    `Pakan: ${String(pen.foodCount)} | Ramuan: ${String(pen.elixirCount)} | Ekspedisi: ${expBox}`,
    "",
    "*Koleksi Pet:*",
    ...ownedLines,
    ...(lockedPets.length > 0 ? ["", `Belum dimiliki: ${lockedPets.map((p) => p.id).join(", ")}`] : []),
    "",
    "Perintah: .pilihpet <pet> | .feed <pet> | .ramuan <pet> | .evolusi [pet] | .ekspedisipet <pet>",
  ].join("\n");
}

export function formatPetShopCatalogMessage(): string {
  const shopLines = PET_SHOP_CATALOG.map(
    (p, idx) => `*${String(idx + 1)}. ${p.label}* (${p.id}) - *${formatCompactRupiah(p.price)}* (Min Lv.${String(p.minLevel)})\n  ${p.desc}`,
  );
  const eggLines = PET_EGG_CATALOG.map(
    (e) => `- *${e.label}* (${e.id}): *${formatCompactRupiah(e.price)}* | Min Lv.${String(e.minLevel)} (100% menetas)`,
  );
  return [
    "*[ PET SHOP & TELUR PET ]*",
    "Adopsi pet dan tingkatkan Combat Power kamu.",
    "",
    "*Adopsi Langsung:*",
    ...shopLines,
    "",
    "*Gacha Telur Pet:*",
    ...eggLines,
    "",
    "Perintah: .petshop beli <pet> | .telurpet <biasa|langka|mitos>",
  ].join("\n");
}
