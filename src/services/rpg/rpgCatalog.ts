import { PET_EXPEDITION_DURATION_MS } from "./cooldownCatalog";
import {
  clampPetStage,
  ENCHANT_MIN_TOOL_LEVEL,
  getPetPowerMultiplier,
  MAX_PET_LEVEL,
  MAX_PET_STAGE,
  MAX_TOOL_LEVEL,
  type CrateType,
  type PetEvolutionStage,
  type PetType,
  type ToolEnchantId,
  type ToolEnchantTier,
  type ToolType,
} from "./rpgState";

export {
  ENCHANT_MIN_TOOL_LEVEL,
  getPetPowerMultiplier,
  MAX_PET_LEVEL,
  MAX_PET_STAGE,
  MAX_TOOL_LEVEL,
  PET_EXPEDITION_DURATION_MS,
};

export interface ShopItemSpec {
  id: string;
  label: string;
  category: "supply" | "crate" | "material" | "food" | "alchemy";
  buyPrice: bigint | null; // null = hanya bisa didapat dari produksi/masak/racik, tidak dijual di toko
  sellPrice: bigint;
  isCrate?: CrateType;
}

export const SHOP_CATALOG: readonly ShopItemSpec[] = [
  // Supplies
  { id: "potion", label: "Potion HP (+40 HP)", category: "supply", buyPrice: 400_000n, sellPrice: 140_000n },
  { id: "makananpet", label: "Pakan Pet", category: "supply", buyPrice: 700_000n, sellPrice: 230_000n },
  { id: "ramuanpet", label: "Ramuan Kuat Pet", category: "supply", buyPrice: 6_000_000n, sellPrice: 2_100_000n },
  // Crates (uang murni ~60% harga beli & cashback jual <90% agar bebas spam cetak uang)
  { id: "common", label: "Common Crate", category: "crate", buyPrice: 2_500_000n, sellPrice: 900_000n, isCrate: "common" },
  { id: "uncommon", label: "Uncommon Crate", category: "crate", buyPrice: 7_500_000n, sellPrice: 2_500_000n, isCrate: "uncommon" },
  { id: "mythic", label: "Mythic Crate", category: "crate", buyPrice: 22_000_000n, sellPrice: 7_500_000n, isCrate: "mythic" },
  { id: "legendary", label: "Legendary Crate", category: "crate", buyPrice: 65_000_000n, sellPrice: 22_000_000n, isCrate: "legendary" },
  // Raw materials
  { id: "kayu", label: "Kayu", category: "material", buyPrice: 220_000n, sellPrice: 80_000n },
  { id: "batu", label: "Batu", category: "material", buyPrice: 250_000n, sellPrice: 90_000n },
  { id: "besi", label: "Bijih Besi", category: "material", buyPrice: 500_000n, sellPrice: 180_000n },
  { id: "emas", label: "Bongkahan Emas", category: "material", buyPrice: 1_200_000n, sellPrice: 450_000n },
  { id: "berlian", label: "Berlian", category: "material", buyPrice: 3_500_000n, sellPrice: 1_250_000n },
  // Farm & hunt raw food
  { id: "apel", label: "Apel", category: "food", buyPrice: null, sellPrice: 40_000n },
  { id: "pisang", label: "Pisang", category: "food", buyPrice: null, sellPrice: 40_000n },
  { id: "anggur", label: "Anggur", category: "food", buyPrice: null, sellPrice: 55_000n },
  { id: "mangga", label: "Mangga", category: "food", buyPrice: null, sellPrice: 60_000n },
  { id: "daging", label: "Daging Segar", category: "food", buyPrice: null, sellPrice: 90_000n },
  { id: "ikan", label: "Ikan Segar", category: "food", buyPrice: null, sellPrice: 85_000n },
  // Cooked luxury food (.masak)
  { id: "salad", label: "Salad Buah Sultan", category: "food", buyPrice: null, sellPrice: 450_000n },
  { id: "jus", label: "Jus Tropis Premium", category: "food", buyPrice: null, sellPrice: 500_000n },
  { id: "steak", label: "Steak Wagyu A5", category: "food", buyPrice: null, sellPrice: 750_000n },
  { id: "sup", label: "Sup Seafood Mewah", category: "food", buyPrice: null, sellPrice: 850_000n },
  { id: "nasigoreng", label: "Nasi Goreng Sultan", category: "food", buyPrice: null, sellPrice: 1_000_000n },
  // Lab Alkemis (.racik) — eksklusif hasil racikan alam, tidak dijual di toko
  { id: "elixir", label: "Elixir Kehidupan", category: "alchemy", buyPrice: null, sellPrice: 900_000n },
  { id: "kapsulpet", label: "Kapsul Fokus Pet", category: "alchemy", buyPrice: null, sellPrice: 1_100_000n },
  { id: "batutempa", label: "Batu Tempa Alkemis", category: "alchemy", buyPrice: null, sellPrice: 5_500_000n },
  { id: "jampasir", label: "Jam Pasir Alkemis", category: "alchemy", buyPrice: null, sellPrice: 12_000_000n },
] as const;

export const SHOP_ITEM_MAP = new Map<string, ShopItemSpec>(
  SHOP_CATALOG.map((item) => [item.id, item]),
);

export interface CookRecipeSpec {
  id: string;
  label: string;
  ingredients: Record<string, number>;
  xp: number;
  sellPrice: bigint;
}

export const COOK_RECIPES: readonly CookRecipeSpec[] = [
  {
    id: "salad",
    label: "Salad Buah Sultan",
    ingredients: { apel: 2, mangga: 2 },
    xp: 45,
    sellPrice: 450_000n,
  },
  {
    id: "jus",
    label: "Jus Tropis Premium",
    ingredients: { pisang: 2, anggur: 2 },
    xp: 45,
    sellPrice: 500_000n,
  },
  {
    id: "steak",
    label: "Steak Wagyu A5",
    ingredients: { daging: 2, kayu: 2 },
    xp: 65,
    sellPrice: 750_000n,
  },
  {
    id: "sup",
    label: "Sup Seafood Mewah",
    ingredients: { ikan: 2, apel: 2, kayu: 1 },
    xp: 75,
    sellPrice: 850_000n,
  },
  {
    id: "nasigoreng",
    label: "Nasi Goreng Sultan",
    ingredients: { daging: 1, ikan: 1, kayu: 2 },
    xp: 85,
    sellPrice: 1_000_000n,
  },
] as const;

export const COOK_RECIPE_MAP = new Map<string, CookRecipeSpec>(
  COOK_RECIPES.map((r) => [r.id, r]),
);

export type AlchemyItemId = "elixir" | "kapsulpet" | "batutempa" | "jampasir";

export interface AlchemyRecipeSpec {
  id: AlchemyItemId;
  label: string;
  ingredients: Record<string, number>;
  xp: number;
  effectDesc: string;
}

export const KAPSUL_PET_EXP = 1_200;

export const ALCHEMY_RECIPES: readonly AlchemyRecipeSpec[] = [
  {
    id: "elixir",
    label: "Elixir Kehidupan",
    ingredients: { apel: 4, daging: 3, ikan: 2, emas: 1 },
    xp: 120,
    effectDesc: "Pulih HP ke 100/100 penuh & bebas UGD seketika (.pakai elixir)",
  },
  {
    id: "kapsulpet",
    label: "Kapsul Fokus Pet",
    ingredients: { daging: 4, ikan: 4, pisang: 4, batu: 4 },
    xp: 130,
    effectDesc: "+1.200 EXP langsung ke Pet aktif +25% kenyang (.pakai kapsulpet <pet>)",
  },
  {
    id: "batutempa",
    label: "Batu Tempa Alkemis",
    ingredients: { besi: 12, emas: 5, berlian: 2 },
    xp: 180,
    effectDesc: "Material bantu .enchant <alat> batu (Epic 45% & Mythic 28%)",
  },
  {
    id: "jampasir",
    label: "Jam Pasir Alkemis",
    ingredients: { emas: 8, berlian: 4, kayu: 10, batu: 10 },
    xp: 240,
    effectDesc: "Reset 1 cooldown aksi RPG aktif (CD pakai 18 jam: .pakai jampasir <aksi>)",
  },
] as const;

export const ALCHEMY_RECIPE_MAP = new Map<string, AlchemyRecipeSpec>(
  ALCHEMY_RECIPES.map((r) => [r.id, r]),
);

export function normalizeAlchemyItemId(raw: string | undefined): AlchemyItemId | null {
  const val = (raw ?? "").trim().toLowerCase();
  if (val === "elixir" || val === "elixirkehidupan") return "elixir";
  if (val === "kapsulpet" || val === "kapsul") return "kapsulpet";
  if (val === "batutempa" || val === "batu") return "batutempa";
  if (val === "jampasir" || val === "hourglass") return "jampasir";
  return null;
}

export const ALCHEMY_HOURGLASS_RESETTABLE: Record<
  string,
  { cooldownKey: string; label: string }
> = {
  mulung: { cooldownKey: "mulung", label: ".mulung" },
  kerja: { cooldownKey: "kerja", label: ".kerja" },
  ojek: { cooldownKey: "ojek", label: ".ojek" },
  nambang: { cooldownKey: "nambang", label: ".nambang" },
  berburu: { cooldownKey: "berburu", label: ".berburu" },
  mancing: { cooldownKey: "mancing", label: ".mancing" },
  adventure: { cooldownKey: "adventure", label: ".adventure" },
  adv: { cooldownKey: "adventure", label: ".adventure" },
  nebang: { cooldownKey: "nebang", label: ".nebang" },
  berkebon: { cooldownKey: "berkebon", label: ".berkebon" },
  berkebun: { cooldownKey: "berkebon", label: ".berkebon" },
  dungeon: { cooldownKey: "dungeon", label: ".dungeon" },
  fightkucing: { cooldownKey: "fight_kucing", label: ".fightkucing" },
  fightkyubi: { cooldownKey: "fight_kyubi", label: ".fightkyubi" },
  fightcentaur: { cooldownKey: "fight_centaur", label: ".fightcentaur" },
  fightgriffin: { cooldownKey: "fight_griffin", label: ".fightgriffin" },
  fightnaga: { cooldownKey: "fight_naga", label: ".fightnaga" },
  fightphonix: { cooldownKey: "fight_phonix", label: ".fightphonix" },
  fightphoenix: { cooldownKey: "fight_phonix", label: ".fightphonix" },
};

export interface ToolCraftSpec {
  id: ToolType;
  label: string;
  bonusDesc: string;
  craftCostMoney: bigint;
  craftMaterials: Record<string, number>;
  upgradeMoneyPerLevel: bigint;
  upgradeMaterials: Record<string, number>;
}

export const TOOL_SPECS: Record<ToolType, ToolCraftSpec> = {
  sword: {
    id: "sword",
    label: "Pedang",
    bonusDesc: "+Power tempur (Lv.1-30) & mendukung .enchant mulai Lv.20",
    craftCostMoney: 3_000_000n,
    craftMaterials: { kayu: 4, besi: 3 },
    upgradeMoneyPerLevel: 3_500_000n,
    upgradeMaterials: { besi: 2, emas: 1 },
  },
  armor: {
    id: "armor",
    label: "Armor Zirah",
    bonusDesc: "Kurangi damage boss hingga -55% (Lv.30) & mendukung .enchant mulai Lv.20",
    craftCostMoney: 3_500_000n,
    craftMaterials: { batu: 4, besi: 4 },
    upgradeMoneyPerLevel: 4_000_000n,
    upgradeMaterials: { besi: 3, emas: 1 },
  },
  pickaxe: {
    id: "pickaxe",
    label: "Pickaxe",
    bonusDesc: "+Bonus uang terukur (cap +230%) & drop material langka emas/berlian s/d Lv.30",
    craftCostMoney: 2_500_000n,
    craftMaterials: { kayu: 4, batu: 4 },
    upgradeMoneyPerLevel: 3_000_000n,
    upgradeMaterials: { kayu: 2, besi: 2 },
  },
  fishingrod: {
    id: "fishingrod",
    label: "Pancingan",
    bonusDesc: "+Bonus uang terukur (cap +230%) & bonus ikan/bahan alam s/d Lv.30",
    craftCostMoney: 2_500_000n,
    craftMaterials: { kayu: 5, besi: 1 },
    upgradeMoneyPerLevel: 3_000_000n,
    upgradeMaterials: { kayu: 3, emas: 1 },
  },
};

/**
 * Biaya uang & material untuk upgrade 1 langkah menuju `targetLevel` (1..30).
 * Lv. 1-10 tetap terjangkau; Lv. 11-20 (Master) & Lv. 21-30 (Mythic) naik progresif
 * dan menuntut emas + berlian sebagai rem inflasi.
 */
export function getToolUpgradeRequirements(
  toolId: ToolType,
  targetLevel: number,
): { moneyCost: bigint; materials: Record<string, number> } {
  const spec = TOOL_SPECS[toolId];
  const lv = Math.max(2, Math.min(MAX_TOOL_LEVEL, Math.floor(targetLevel)));
  const materials: Record<string, number> = {};

  for (const [mat, reqBase] of Object.entries(spec.upgradeMaterials)) {
    materials[mat] = reqBase * lv;
  }

  if (lv <= 10) {
    return {
      moneyCost: spec.upgradeMoneyPerLevel * BigInt(lv),
      materials,
    };
  }

  if (lv <= 20) {
    const over10 = lv - 10;
    const multiplierTenths = BigInt(20 + over10 * 2); // 2.2x .. 4.0x
    const moneyCost = (spec.upgradeMoneyPerLevel * BigInt(lv) * multiplierTenths) / 10n;
    materials.emas = Math.max(materials.emas ?? 0, lv + over10);
    materials.berlian = Math.ceil(over10 / 3); // 1..4 berlian
    return { moneyCost, materials };
  }

  const over20 = lv - 20;
  const multiplierTenths = BigInt(40 + over20 * 4); // 4.4x .. 8.0x
  const moneyCost = (spec.upgradeMoneyPerLevel * BigInt(lv) * multiplierTenths) / 10n;
  materials.emas = Math.max(materials.emas ?? 0, lv + (lv - 10) * 2);
  materials.berlian = 4 + over20; // 5..14 berlian
  return { moneyCost, materials };
}

export interface ToolEnchantSpec {
  id: ToolEnchantId;
  tool: ToolType;
  name: string;
  effectByTier: Record<ToolEnchantTier, string>;
}

export const TOOL_ENCHANT_MONEY_COST = 120_000_000n;
export const TOOL_ENCHANT_MATERIALS: Record<string, number> = {
  emas: 10,
  berlian: 4,
};

export const TOOL_ENCHANT_TIER_LABELS: Record<ToolEnchantTier, string> = {
  rare: "Rare",
  epic: "Epic",
  mythic: "Mythic",
};

export const ENCHANT_VAMPIRIC_HEAL: Record<ToolEnchantTier, number> = {
  rare: 6,
  epic: 10,
  mythic: 15,
};

export const ENCHANT_BOSS_SLAYER_PCT: Record<ToolEnchantTier, number> = {
  rare: 10,
  epic: 18,
  mythic: 26,
};

export const ENCHANT_EXECUTIONER_CRIT: Record<ToolEnchantTier, number> = {
  rare: 0.08,
  epic: 0.13,
  mythic: 0.18,
};

export const ENCHANT_THORNS_PCT: Record<ToolEnchantTier, number> = {
  rare: 25,
  epic: 35,
  mythic: 45,
};

export const ENCHANT_VEIN_BONUS: Record<ToolEnchantTier, number> = {
  rare: 0.12,
  epic: 0.22,
  mythic: 0.35,
};

export const ENCHANT_TREASURE_BONUS: Record<ToolEnchantTier, number> = {
  rare: 0.08,
  epic: 0.14,
  mythic: 0.22,
};

export const ENCHANT_ABUNDANT_EXTRA: Record<ToolEnchantTier, number> = {
  rare: 1,
  epic: 2,
  mythic: 3,
};

export const TOOL_ENCHANT_CATALOG: readonly ToolEnchantSpec[] = [
  {
    id: "vampiric",
    tool: "sword",
    name: "Vampiric",
    effectByTier: {
      rare: "Pulih +6 HP tiap menang Boss/Adventure",
      epic: "Pulih +10 HP tiap menang Boss/Adventure",
      mythic: "Pulih +15 HP tiap menang Boss/Adventure",
    },
  },
  {
    id: "boss_slayer",
    tool: "sword",
    name: "Boss Slayer",
    effectByTier: {
      rare: "+10% Damage efektif ke World Boss & Fight Boss",
      epic: "+18% Damage efektif ke World Boss & Fight Boss",
      mythic: "+26% Damage efektif ke World Boss & Fight Boss",
    },
  },
  {
    id: "executioner",
    tool: "sword",
    name: "Executioner",
    effectByTier: {
      rare: "+8% Crit Chance tempur",
      epic: "+13% Crit Chance tempur",
      mythic: "+18% Crit Chance tempur",
    },
  },
  {
    id: "thorns",
    tool: "armor",
    name: "Thorns",
    effectByTier: {
      rare: "Pantul denda/damage 25% saat diserang/dimaling",
      epic: "Pantul denda/damage 35% saat diserang/dimaling",
      mythic: "Pantul denda/damage 45% saat diserang/dimaling",
    },
  },
  {
    id: "fortress",
    tool: "armor",
    name: "Fortress",
    effectByTier: {
      rare: "Tambahan -5% Damage Boss (total cap 62%)",
      epic: "Tambahan -8% Damage Boss (total cap 62%)",
      mythic: "Tambahan -12% Damage Boss (total cap 62%)",
    },
  },
  {
    id: "sturdy",
    tool: "armor",
    name: "Sturdy Plate",
    effectByTier: {
      rare: "Hemat -30% keausan durability tempur",
      epic: "Hemat -40% keausan durability tempur",
      mythic: "Hemat -50% keausan durability tempur",
    },
  },
  {
    id: "vein_seeker",
    tool: "pickaxe",
    name: "Vein Seeker",
    effectByTier: {
      rare: "+12% peluang drop emas/berlian saat .nebang & .nambang",
      epic: "+22% peluang drop emas/berlian saat .nebang & .nambang",
      mythic: "+35% peluang drop emas/berlian saat .nebang & .nambang",
    },
  },
  {
    id: "sturdy",
    tool: "pickaxe",
    name: "Unbreaking",
    effectByTier: {
      rare: "Hemat -30% keausan durability Pickaxe",
      epic: "Hemat -40% keausan durability Pickaxe",
      mythic: "Hemat -50% keausan durability Pickaxe",
    },
  },
  {
    id: "treasure_catch",
    tool: "fishingrod",
    name: "Treasure Catch",
    effectByTier: {
      rare: "+8% peluang bonus supply/peti saat .berkebon & .mancing",
      epic: "+14% peluang bonus supply/peti saat .berkebon & .mancing",
      mythic: "+22% peluang bonus supply/peti saat .berkebon & .mancing",
    },
  },
  {
    id: "abundant_harvest",
    tool: "fishingrod",
    name: "Abundant Harvest",
    effectByTier: {
      rare: "+1 bahan alam ekstra saat .berkebon & .mancing",
      epic: "+2 bahan alam ekstra saat .berkebon & .mancing",
      mythic: "+3 bahan alam ekstra saat .berkebon & .mancing",
    },
  },
] as const;

export function getToolEnchantsForTool(tool: ToolType): ToolEnchantSpec[] {
  return TOOL_ENCHANT_CATALOG.filter((e) => e.tool === tool);
}

export function findToolEnchantSpec(
  tool: ToolType,
  enchantId: ToolEnchantId,
): ToolEnchantSpec | null {
  return TOOL_ENCHANT_CATALOG.find((e) => e.tool === tool && e.id === enchantId) ?? null;
}

export function formatToolEnchantTag(
  tool: ToolType,
  enchant: { id: ToolEnchantId; tier: ToolEnchantTier } | null | undefined,
): string {
  if (!enchant) return "";
  const spec = findToolEnchantSpec(tool, enchant.id);
  const name = spec?.name ?? enchant.id;
  return `[${TOOL_ENCHANT_TIER_LABELS[enchant.tier]} ${name}]`;
}

export interface BossAutoWinCriteria {
  minSwordLv: number;
  minArmorLv: number;
  minPower: number;
}

export interface BossEvolutionPhaseSpec {
  evolvedName: string;
  chance: number;
  minTriggerPower: number;
  powerMinRatioPct: number;
  powerMaxRatioPct: number;
}

export interface BossFightSpec {
  id: PetType;
  label: string;
  bossName: string;
  power: number;
  powerMin: number;
  powerMax: number;
  autoWin: BossAutoWinCriteria | null;
  evolvePhase: BossEvolutionPhaseSpec | null;
  hpDamageOnWin: number;
  hpDamageOnLose: number;
  minMoney: number;
  maxMoney: number;
  xp: number;
  crateDrop: CrateType;
  crateDropChance: number;
  petDropChance: number;
}

export const BOSS_FIGHT_SPECS: Record<PetType, BossFightSpec> = {
  kucing: {
    id: "kucing",
    label: "Kucing",
    bossName: "Raja Kucing Oren",
    power: 115,
    powerMin: 85,
    powerMax: 145,
    autoWin: { minSwordLv: 3, minArmorLv: 3, minPower: 165 },
    evolvePhase: null,
    hpDamageOnWin: 22,
    hpDamageOnLose: 38,
    minMoney: 600_000,
    maxMoney: 1_100_000,
    xp: 160,
    crateDrop: "common",
    crateDropChance: 0.35,
    petDropChance: 0.3,
  },
  kyubi: {
    id: "kyubi",
    label: "Kyubi",
    bossName: "Rubah Ekor Sembilan",
    power: 210,
    powerMin: 165,
    powerMax: 255,
    autoWin: { minSwordLv: 5, minArmorLv: 5, minPower: 280 },
    evolvePhase: null,
    hpDamageOnWin: 26,
    hpDamageOnLose: 44,
    minMoney: 1_100_000,
    maxMoney: 2_000_000,
    xp: 260,
    crateDrop: "uncommon",
    crateDropChance: 0.32,
    petDropChance: 0.25,
  },
  centaur: {
    id: "centaur",
    label: "Centaur",
    bossName: "Panglima Centaur",
    power: 325,
    powerMin: 265,
    powerMax: 390,
    autoWin: { minSwordLv: 7, minArmorLv: 7, minPower: 430 },
    evolvePhase: null,
    hpDamageOnWin: 30,
    hpDamageOnLose: 50,
    minMoney: 1_800_000,
    maxMoney: 3_200_000,
    xp: 380,
    crateDrop: "uncommon",
    crateDropChance: 0.35,
    petDropChance: 0.2,
  },
  griffin: {
    id: "griffin",
    label: "Griffin",
    bossName: "Griffin Langit Emas",
    power: 455,
    powerMin: 380,
    powerMax: 530,
    autoWin: { minSwordLv: 9, minArmorLv: 9, minPower: 600 },
    evolvePhase: null,
    hpDamageOnWin: 34,
    hpDamageOnLose: 56,
    minMoney: 2_800_000,
    maxMoney: 5_000_000,
    xp: 520,
    crateDrop: "mythic",
    crateDropChance: 0.25,
    petDropChance: 0.18,
  },
  naga: {
    id: "naga",
    label: "Naga",
    bossName: "Naga Purba Kawah",
    power: 680,
    powerMin: 560,
    powerMax: 780,
    autoWin: null,
    evolvePhase: {
      evolvedName: "Abyssal Wyrm Naga [Evolved]",
      chance: 0.22,
      minTriggerPower: 760,
      powerMinRatioPct: 96,
      powerMaxRatioPct: 126,
    },
    hpDamageOnWin: 42,
    hpDamageOnLose: 68,
    minMoney: 4_200_000,
    maxMoney: 7_200_000,
    xp: 720,
    crateDrop: "mythic",
    crateDropChance: 0.28,
    petDropChance: 0.15,
  },
  phonix: {
    id: "phonix",
    label: "Phonix",
    bossName: "Immortal Phoenix",
    power: 900,
    powerMin: 760,
    powerMax: 1080,
    autoWin: null,
    evolvePhase: {
      evolvedName: "Crimson Eternal Phoenix [Evolved]",
      chance: 0.3,
      minTriggerPower: 950,
      powerMinRatioPct: 98,
      powerMaxRatioPct: 132,
    },
    hpDamageOnWin: 48,
    hpDamageOnLose: 78,
    minMoney: 6_000_000,
    maxMoney: 10_500_000,
    xp: 1_000,
    crateDrop: "legendary",
    crateDropChance: 0.2,
    petDropChance: 0.12,
  },
};

export interface CrateLootSpec {
  id: CrateType;
  label: string;
  minMoney: number;
  maxMoney: number;
  xp: number;
  petChance: number;
  petPool: readonly PetType[];
  itemRolls: number;
  itemPool: readonly { id: string; min: number; max: number }[];
}

export const CRATE_LOOT_SPECS: Record<CrateType, CrateLootSpec> = {
  common: {
    id: "common",
    label: "Common Crate",
    minMoney: 1_200_000,
    maxMoney: 1_900_000,
    xp: 30,
    petChance: 0.12,
    petPool: ["kucing", "kyubi"],
    itemRolls: 1,
    itemPool: [
      { id: "potion", min: 2, max: 4 },
      { id: "kayu", min: 4, max: 8 },
      { id: "batu", min: 4, max: 7 },
      { id: "makananpet", min: 2, max: 4 },
    ],
  },
  uncommon: {
    id: "uncommon",
    label: "Uncommon Crate",
    minMoney: 3_500_000,
    maxMoney: 5_800_000,
    xp: 75,
    petChance: 0.2,
    petPool: ["kucing", "kyubi", "centaur"],
    itemRolls: 1,
    itemPool: [
      { id: "besi", min: 6, max: 10 },
      { id: "emas", min: 2, max: 4 },
      { id: "makananpet", min: 6, max: 10 },
      { id: "ramuanpet", min: 1, max: 1 },
    ],
  },
  mythic: {
    id: "mythic",
    label: "Mythic Crate",
    minMoney: 10_000_000,
    maxMoney: 16_500_000,
    xp: 180,
    petChance: 0.32,
    petPool: ["centaur", "griffin", "naga"],
    itemRolls: 2,
    itemPool: [
      { id: "emas", min: 4, max: 6 },
      { id: "berlian", min: 1, max: 2 },
      { id: "ramuanpet", min: 1, max: 2 },
      { id: "potion", min: 10, max: 18 },
    ],
  },
  legendary: {
    id: "legendary",
    label: "Legendary Crate",
    minMoney: 30_000_000,
    maxMoney: 48_000_000,
    xp: 380,
    petChance: 0.5,
    petPool: ["griffin", "naga", "phonix"],
    itemRolls: 2,
    itemPool: [
      { id: "berlian", min: 3, max: 6 },
      { id: "emas", min: 10, max: 16 },
      { id: "ramuanpet", min: 3, max: 5 },
      { id: "makananpet", min: 25, max: 45 },
    ],
  },
};

export const PET_LABELS: Record<PetType, string> = {
  kucing: "Kucing",
  kyubi: "Kyubi",
  centaur: "Centaur",
  griffin: "Griffin",
  naga: "Naga",
  phonix: "Phonix",
};

export const PET_TIER_WEIGHT: Record<PetType, number> = {
  kucing: 1,
  kyubi: 2,
  centaur: 3,
  griffin: 4,
  naga: 5,
  phonix: 6,
};

export interface PetEvolutionStageSpec {
  stage: PetEvolutionStage;
  name: string;
  minPetLevel: number;
  costMoney: bigint;
  materials: Record<string, number>;
  powerMultiplier: number;
}

export interface PetSpeciesPerkSpec {
  title: string;
  perkSummaryByStage: readonly [string, string, string, string, string, string];
}

export const PET_KUCING_CRATE_BONUS = [0, 0.05, 0.1, 0.16, 0.22, 0.3] as const;
export const PET_KUCING_BOSS_DROP_BONUS = [0, 0.03, 0.06, 0.1, 0.14, 0.2] as const;
export const PET_KYUBI_BOSS_MONEY_PCT = [0, 6, 12, 20, 28, 38] as const;
export const PET_KYUBI_EXP_MONEY_PCT = [0, 8, 15, 25, 35, 48] as const;
export const PET_CENTAUR_VANGUARD_POWER = [0, 25, 55, 110, 200, 340] as const;
export const PET_CENTAUR_HUNGER_DISCOUNT = [0, 4, 8, 12, 18, 25] as const;
export const PET_GRIFFIN_BOSS_MIT_PCT = [0, 5, 10, 16, 22, 28] as const;
export const PET_GRIFFIN_EXP_SUPPLY_BONUS = [0, 1, 1, 2, 3, 5] as const;
export const PET_NAGA_POWER_MULT = [1, 1.06, 1.12, 1.2, 1.28, 1.38] as const;
export const PET_NAGA_MINERAL_BONUS = [0, 1, 2, 3, 4, 6] as const;
export const PET_PHONIX_BOSS_XP_PCT = [0, 10, 20, 35, 50, 70] as const;
export const PET_PHONIX_EXP_XP_PCT = [0, 15, 30, 50, 70, 90] as const;
export const PET_PHONIX_BOSS_MIT_PCT = [0, 6, 12, 20, 25, 32] as const;

function buildStageCost(tier: number, stage: PetEvolutionStage): {
  costMoney: bigint;
  materials: Record<string, number>;
} {
  if (stage === 0) {
    return { costMoney: 0n, materials: {} };
  }
  if (stage === 1) {
    return {
      costMoney: BigInt(tier) * 5_000_000n,
      materials: { emas: 2 + tier, ramuanpet: 1 },
    };
  }
  if (stage === 2) {
    return {
      costMoney: BigInt(tier) * 15_000_000n,
      materials: { emas: 4 + tier * 2, berlian: 1 + Math.floor(tier / 2), ramuanpet: 2 },
    };
  }
  if (stage === 3) {
    return {
      costMoney: BigInt(tier) * 40_000_000n,
      materials: { emas: 8 + tier * 3, berlian: 4 + tier, ramuanpet: 4 },
    };
  }
  if (stage === 4) {
    return {
      costMoney: BigInt(tier) * 120_000_000n,
      materials: { emas: 15 + tier * 5, berlian: 10 + tier * 3, ramuanpet: 8 },
    };
  }
  return {
    costMoney: BigInt(tier) * 300_000_000n,
    materials: { emas: 30 + tier * 8, berlian: 22 + tier * 5, ramuanpet: 15 },
  };
}

function buildEvolutionPath(
  petId: PetType,
  names: readonly [string, string, string, string, string, string],
): readonly [
  PetEvolutionStageSpec,
  PetEvolutionStageSpec,
  PetEvolutionStageSpec,
  PetEvolutionStageSpec,
  PetEvolutionStageSpec,
  PetEvolutionStageSpec,
] {
  const tier = PET_TIER_WEIGHT[petId];
  const minLevels: readonly [number, number, number, number, number, number] = [
    1, 10, 20, 30, 40, 50,
  ];
  const mults: readonly [number, number, number, number, number, number] = [
    getPetPowerMultiplier(0),
    getPetPowerMultiplier(1),
    getPetPowerMultiplier(2),
    getPetPowerMultiplier(3),
    getPetPowerMultiplier(4),
    getPetPowerMultiplier(5),
  ];
  const buildEntry = (stage: PetEvolutionStage): PetEvolutionStageSpec => {
    const cost = buildStageCost(tier, stage);
    return {
      stage,
      name: names[stage],
      minPetLevel: minLevels[stage],
      costMoney: cost.costMoney,
      materials: cost.materials,
      powerMultiplier: mults[stage],
    };
  };
  return [
    buildEntry(0),
    buildEntry(1),
    buildEntry(2),
    buildEntry(3),
    buildEntry(4),
    buildEntry(5),
  ];
}

export const PET_EVOLUTION_PATHS: Record<
  PetType,
  readonly [
    PetEvolutionStageSpec,
    PetEvolutionStageSpec,
    PetEvolutionStageSpec,
    PetEvolutionStageSpec,
    PetEvolutionStageSpec,
    PetEvolutionStageSpec,
  ]
> = {
  kucing: buildEvolutionPath("kucing", [
    "Kucing",
    "Battle Kucing",
    "Golden Saber Kucing",
    "Ancient Bastet Kucing",
    "Mystic Pharaoh Kucing",
    "Celestial Bastet Deity",
  ]),
  kyubi: buildEvolutionPath("kyubi", [
    "Kyubi",
    "Blue Flame Kyubi",
    "Gold Nine-Tail Kyubi",
    "Ancient Spirit Kyubi",
    "Phantom Nine-Tail Kyubi",
    "Celestial Kitsune Empress",
  ]),
  centaur: buildEvolutionPath("centaur", [
    "Centaur",
    "Iron Knight Centaur",
    "Paladin Gold Centaur",
    "Ancient Warlord Centaur",
    "Astral Conqueror Centaur",
    "Olympus Titan Centaur",
  ]),
  griffin: buildEvolutionPath("griffin", [
    "Griffin",
    "Silver Sky Griffin",
    "Royal Gold Griffin",
    "Ancient Apex Griffin",
    "Storm Sovereign Griffin",
    "Seraphic Sky Griffin",
  ]),
  naga: buildEvolutionPath("naga", [
    "Naga",
    "Crimson Wyvern Naga",
    "Imperial Gold Naga",
    "Ancient Sky Naga",
    "Starlight Sovereign Naga",
    "Primordial Void Dragon",
  ]),
  phonix: buildEvolutionPath("phonix", [
    "Phonix",
    "Blue Phonix",
    "Gold Phonix",
    "Ancient Phonix",
    "Solar Radiance Phoenix",
    "Eternal Genesis Phoenix",
  ]),
};

export const PET_SPECIES_PERKS: Record<PetType, PetSpeciesPerkSpec> = {
  kucing: {
    title: "Insting Pemburu Harta",
    perkSummaryByStage: [
      "Evolusi di Lv.10 untuk +Drop Pet & Peti Ekspedisi",
      "+3% drop Pet Boss | +5% peluang Peti Ekspedisi",
      "+6% drop Pet Boss | +10% peluang Peti Ekspedisi",
      "+10% drop Pet Boss | +16% peluang Peti Ekspedisi",
      "+14% drop Pet Boss | +22% peluang Peti Ekspedisi",
      "+20% drop Pet Boss | +30% peluang Peti Ekspedisi",
    ],
  },
  kyubi: {
    title: "Pesona Keberuntungan",
    perkSummaryByStage: [
      "Evolusi di Lv.10 untuk +Cuan Ekspedisi & Boss",
      "+6% Rupiah Boss/Dungeon | +8% Cuan Ekspedisi",
      "+12% Rupiah Boss/Dungeon | +15% Cuan Ekspedisi",
      "+20% Rupiah Boss/Dungeon | +25% Cuan Ekspedisi",
      "+28% Rupiah Boss/Dungeon | +35% Cuan Ekspedisi",
      "+38% Rupiah Boss/Dungeon | +48% Cuan Ekspedisi",
    ],
  },
  centaur: {
    title: "Serbuan Vanguard",
    perkSummaryByStage: [
      "Evolusi di Lv.10 untuk +ATK Power & Hemat Hunger",
      "+25 Vanguard Power | -4% lapar ekspedisi",
      "+55 Vanguard Power | -8% lapar ekspedisi",
      "+110 Vanguard Power | -12% lapar ekspedisi",
      "+200 Vanguard Power | -18% lapar ekspedisi",
      "+340 Vanguard Power | -25% lapar ekspedisi",
    ],
  },
  griffin: {
    title: "Perisai Angin Langit",
    perkSummaryByStage: [
      "Evolusi di Lv.10 untuk -Damage Boss & Ekstra Supply",
      "-5% Damage Boss/Dungeon | Peluang supply ekspedisi",
      "-10% Damage Boss/Dungeon | +1 Ramuan/Pakan ekspedisi",
      "-16% Damage Boss/Dungeon | +2 Supply ekstra ekspedisi",
      "-22% Damage Boss/Dungeon | +3 Supply ekstra ekspedisi",
      "-28% Damage Boss/Dungeon | +5 Supply ekstra ekspedisi",
    ],
  },
  naga: {
    title: "Napas Api Purba",
    perkSummaryByStage: [
      "Evolusi di Lv.10 untuk +Power Naga & Material Tambang",
      "+6% Dragonfire Power | +1 material langka ekspedisi",
      "+12% Dragonfire Power | +2 material langka ekspedisi",
      "+20% Dragonfire Power | +3 material langka ekspedisi",
      "+28% Dragonfire Power | +4 material langka ekspedisi",
      "+38% Dragonfire Power | +6 material langka ekspedisi",
    ],
  },
  phonix: {
    title: "Api Abadi Rebirth",
    perkSummaryByStage: [
      "Evolusi di Lv.10 untuk +XP Bonus & -Damage Boss",
      "+10% XP Boss/Ekspedisi | -6% Damage Boss",
      "+20% XP Boss/Ekspedisi | -12% Damage Boss",
      "+35% XP Boss/Ekspedisi | -20% Damage Boss",
      "+50% XP Boss/Ekspedisi | -25% Damage Boss",
      "+70% XP Boss/Ekspedisi | -32% Damage Boss",
    ],
  },
};

export function getPetEvolutionSpec(petId: PetType, stage?: number): PetEvolutionStageSpec {
  const safeStage = clampPetStage(stage);
  return PET_EVOLUTION_PATHS[petId][safeStage];
}

export function getNextPetEvolutionSpec(
  petId: PetType,
  currentStage?: number,
): PetEvolutionStageSpec | null {
  const safeStage = clampPetStage(currentStage);
  if (safeStage >= MAX_PET_STAGE) return null;
  return PET_EVOLUTION_PATHS[petId][(safeStage + 1) as PetEvolutionStage];
}

export function getPetDisplayName(petId: PetType, stage?: number): string {
  return getPetEvolutionSpec(petId, stage).name;
}

export function getPetExpToNextLevel(level: number): number {
  const safeLv = Math.max(1, Math.floor(level));
  if (safeLv < 10) return safeLv * 100;
  if (safeLv < 20) return 3_600 + (safeLv - 10) * 200; // 7-10 ramuan (@550 EXP)
  if (safeLv < 30) return 7_000 + (safeLv - 20) * 550; // 12-20 ramuan (@600 EXP)
  if (safeLv < 40) return 13_800 + (safeLv - 30) * 800; // 20-30 ramuan (@700 EXP)
  return 25_200 + (safeLv - 40) * 950; // 30-40 ramuan (@850 EXP)
}

/**
 * EXP per 1 Ramuan Kuat Pet pada level pet saat ini.
 * Null berarti < Lv.10 (+1 Level instan), Lv.10+ memberi EXP terukur
 * sehingga Lv.20+ terasa makin menantang dan butuh jauh lebih banyak ramuan.
 */
export function getRamuanExpPerBottle(level: number): number | null {
  const safeLv = Math.max(1, Math.floor(level));
  if (safeLv < 10) return null;
  if (safeLv < 20) return 550;
  if (safeLv < 30) return 600;
  if (safeLv < 40) return 700;
  return 850;
}

export function applyPetExpGain(
  currentLevel: number,
  currentExp: number,
  expGained: number,
  maxLevel: number = MAX_PET_LEVEL,
): { level: number; exp: number } {
  let level = Math.max(1, Math.min(maxLevel, Math.floor(currentLevel)));
  let exp = Math.max(0, Math.floor(currentExp + expGained));
  while (level < maxLevel) {
    const needed = getPetExpToNextLevel(level);
    if (exp < needed) break;
    exp -= needed;
    level += 1;
  }
  if (level >= maxLevel) {
    exp = 0;
  }
  return { level, exp };
}

export interface PetShopSpec {
  id: PetType;
  label: string;
  price: bigint;
  minLevel: number;
  desc: string;
}

export const PET_SHOP_CATALOG: readonly PetShopSpec[] = [
  {
    id: "kucing",
    label: "Kucing Oren",
    price: 10_000_000n,
    minLevel: 1,
    desc: "Pet pemula lincah & hemat pakan",
  },
  {
    id: "kyubi",
    label: "Kyubi Rubah",
    price: 32_000_000n,
    minLevel: 8,
    desc: "Rubah berekor sembilan penuh hoki",
  },
  {
    id: "centaur",
    label: "Centaur Ksatria",
    price: 80_000_000n,
    minLevel: 16,
    desc: "Pet menengah tangguh penambah Combat Power",
  },
] as const;

export const PET_SHOP_MAP = new Map<PetType, PetShopSpec>(
  PET_SHOP_CATALOG.map((spec) => [spec.id, spec]),
);

export type PetEggTier = "biasa" | "langka" | "mitos";

export interface PetEggSpec {
  id: PetEggTier;
  label: string;
  price: bigint;
  minLevel: number;
  xp: number;
  pool: readonly { pet: PetType; weight: number }[];
}

export const PET_EGG_CATALOG: readonly PetEggSpec[] = [
  {
    id: "biasa",
    label: "Telur Pet Biasa",
    price: 8_000_000n,
    minLevel: 1,
    xp: 40,
    pool: [
      { pet: "kucing", weight: 55 },
      { pet: "kyubi", weight: 35 },
      { pet: "centaur", weight: 10 },
    ],
  },
  {
    id: "langka",
    label: "Telur Pet Langka",
    price: 28_000_000n,
    minLevel: 5,
    xp: 90,
    pool: [
      { pet: "kyubi", weight: 35 },
      { pet: "centaur", weight: 35 },
      { pet: "griffin", weight: 22 },
      { pet: "naga", weight: 8 },
    ],
  },
  {
    id: "mitos",
    label: "Telur Pet Mitos",
    price: 90_000_000n,
    minLevel: 15,
    xp: 180,
    pool: [
      { pet: "griffin", weight: 40 },
      { pet: "naga", weight: 38 },
      { pet: "phonix", weight: 22 },
    ],
  },
] as const;

export const PET_EGG_MAP = new Map<PetEggTier, PetEggSpec>(
  PET_EGG_CATALOG.map((spec) => [spec.id, spec]),
);

export interface PetExpeditionZoneSpec {
  id: string;
  name: string;
  desc: string;
}

export const PET_EXPEDITION_ZONES: readonly PetExpeditionZoneSpec[] = [
  { id: "lembah_bambu", name: "Lembah Bambu Berkabut", desc: "Kaya kayu, batu & pakan alami" },
  { id: "gua_kristal", name: "Gua Kristal Utara", desc: "Sarang bijih besi & bongkahan emas" },
  { id: "pulau_karang", name: "Pulau Karang Tersembunyi", desc: "Berpeluang membawa peti gacha & ramuan" },
  { id: "kuil_langit", name: "Reruntuhan Kuil Langit", desc: "Zona harta kuno untuk pet pemberani" },
  { id: "kawah_naga", name: "Pinggiran Kawah Naga", desc: "Panas ekstrem berhadiah mineral langka" },
] as const;

export const PET_EXPEDITION_ZONE_MAP = new Map<string, PetExpeditionZoneSpec>(
  PET_EXPEDITION_ZONES.map((z) => [z.id, z]),
);

export const PET_EXPEDITION_HUNGER_COST = 20;

export function normalizePetEggTier(raw: string | undefined): PetEggTier | null {
  const val = (raw ?? "").trim().toLowerCase();
  if (val === "biasa" || val === "common" || val === "normal" || val === "starter") return "biasa";
  if (val === "langka" || val === "rare" || val === "uncommon") return "langka";
  if (val === "mitos" || val === "mythic" || val === "legend" || val === "legendary") return "mitos";
  return null;
}

export function normalizeCrateType(raw: string | undefined): CrateType | null {
  const val = (raw ?? "").trim().toLowerCase();
  if (val === "common" || val === "uncommon" || val === "mythic" || val === "legendary") {
    return val;
  }
  return null;
}

export function normalizeToolType(raw: string | undefined): ToolType | null {
  const val = (raw ?? "").trim().toLowerCase();
  if (val === "sword" || val === "pedang") return "sword";
  if (val === "armor" || val === "zirah") return "armor";
  if (val === "pickaxe" || val === "beliung") return "pickaxe";
  if (val === "fishingrod" || val === "pancing" || val === "pancingan" || val === "rod") {
    return "fishingrod";
  }
  return null;
}

export function normalizePetType(raw: string | undefined): PetType | null {
  const val = (raw ?? "").trim().toLowerCase();
  if (val === "kucing" || val === "cat") return "kucing";
  if (val === "kyubi" || val === "fox" || val === "rubah") return "kyubi";
  if (val === "centaur") return "centaur";
  if (val === "griffin") return "griffin";
  if (val === "naga" || val === "dragon") return "naga";
  if (val === "phonix" || val === "phoenix" || val === "ponix") return "phonix";
  return null;
}
