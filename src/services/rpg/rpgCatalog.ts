import { PET_EXPEDITION_DURATION_MS } from "./cooldownCatalog";
import {
  BOSS_FIGHT_IDS,
  clampPetStage,
  computeTeamPetSynergy,
  ENCHANT_MIN_TOOL_LEVEL,
  getFeaturedPet,
  getPetPowerMultiplier,
  MAX_PET_LEVEL,
  MAX_PET_STAGE,
  MAX_TOOL_LEVEL,
  PET_TYPES,
  resolveSetResonance,
  SOLO_ENDGAME_BOSS_IDS,
  type BossFightId,
  type CrateType,
  type MemberRpgState,
  type PetEvolutionStage,
  type PetType,
  type SoloEndgameBossId,
  type ToolEnchantId,
  type ToolEnchantTier,
  type ToolType,
} from "./rpgState";

export {
  BOSS_FIGHT_IDS,
  ENCHANT_MIN_TOOL_LEVEL,
  getPetPowerMultiplier,
  MAX_PET_LEVEL,
  MAX_PET_STAGE,
  MAX_TOOL_LEVEL,
  PET_EXPEDITION_DURATION_MS,
  SOLO_ENDGAME_BOSS_IDS,
  type BossFightId,
  type SoloEndgameBossId,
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
  { id: "ramuanpet", label: "Ramuan Kuat Pet", category: "supply", buyPrice: 3_500_000n, sellPrice: 1_250_000n },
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

export const KAPSUL_PET_EXP = 3_000;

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
    effectDesc: "+3.000 EXP langsung ke Pet aktif +25% kenyang (.pakai kapsulpet <pet>)",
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
  fighttitan: { cooldownKey: "fight_titan", label: ".fighttitan" },
  fightmonarch: { cooldownKey: "fight_monarch", label: ".fightmonarch" },
  fightoverlord: { cooldownKey: "fight_overlord", label: ".fightoverlord" },
  fightchronos: { cooldownKey: "fight_overlord", label: ".fightoverlord" },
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
    const multiplierBps = BigInt(130 + over10 * 5); // 1.35x .. 1.80x
    const moneyCost = (spec.upgradeMoneyPerLevel * BigInt(lv) * multiplierBps) / 100n;
    materials.emas = Math.ceil((lv * 7) / 10);
    materials.berlian = Math.ceil(over10 / 5); // 1..2 berlian
    return { moneyCost, materials };
  }

  const over20 = lv - 20;
  const multiplierBps = BigInt(190 + over20 * 10); // 2.00x .. 2.90x
  const moneyCost = (spec.upgradeMoneyPerLevel * BigInt(lv) * multiplierBps) / 100n;
  materials.emas = Math.ceil((lv * 9) / 10);
  materials.berlian = 1 + Math.ceil(over20 / 3); // 2..5 berlian
  return { moneyCost, materials };
}

export interface ToolEnchantSpec {
  id: ToolEnchantId;
  tool: ToolType;
  name: string;
  effectByTier: Record<ToolEnchantTier, string>;
}

export const TOOL_ENCHANT_MONEY_COST = 50_000_000n;
export const TOOL_ENCHANT_MATERIALS: Record<string, number> = {
  emas: 6,
  berlian: 2,
};

export const TOOL_ENCHANT_TIER_LABELS: Record<ToolEnchantTier, string> = {
  rare: "Rare",
  epic: "Epic",
  mythic: "Mythic",
};

export const ENCHANT_VAMPIRIC_HEAL: Record<ToolEnchantTier, number> = {
  rare: 6,
  epic: 12,
  mythic: 20,
};

export const ENCHANT_BOSS_SLAYER_PCT: Record<ToolEnchantTier, number> = {
  rare: 12,
  epic: 22,
  mythic: 35,
};

export const ENCHANT_BOSS_SLAYER_WB_CAP_PCT: Record<ToolEnchantTier, number> = {
  rare: 15,
  epic: 28,
  mythic: 45,
};

export const ENCHANT_EXECUTIONER_CRIT: Record<ToolEnchantTier, number> = {
  rare: 0.1,
  epic: 0.16,
  mythic: 0.24,
};

export const ENCHANT_EXECUTIONER_MONEY_PCT = 25;

export const ENCHANT_THORNS_PCT: Record<ToolEnchantTier, number> = {
  rare: 25,
  epic: 35,
  mythic: 45,
};

export const ENCHANT_THORNS_BOSS_DMG_PCT: Record<ToolEnchantTier, number> = {
  rare: 8,
  epic: 14,
  mythic: 22,
};

export const ENCHANT_STURDY_REPAIR_DISCOUNT_PCT = 25;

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

export const ENCHANT_ABUNDANT_MONEY_PCT: Record<ToolEnchantTier, number> = {
  rare: 10,
  epic: 18,
  mythic: 28,
};

export const TOOL_ENCHANT_CATALOG: readonly ToolEnchantSpec[] = [
  {
    id: "vampiric",
    tool: "sword",
    name: "Vampiric",
    effectByTier: {
      rare: "Pulih +6 HP di Boss / World Boss / Dungeon / Adventure",
      epic: "Pulih +12 HP di Boss / World Boss / Dungeon / Adventure",
      mythic: "Pulih +20 HP di Boss / World Boss / Dungeon / Adventure",
    },
  },
  {
    id: "boss_slayer",
    tool: "sword",
    name: "Boss Slayer",
    effectByTier: {
      rare: "+12% ATK Boss/Dungeon & +15% Cap Hit World Boss",
      epic: "+22% ATK Boss/Dungeon & +28% Cap Hit World Boss",
      mythic: "+35% ATK Boss/Dungeon & +45% Cap Hit World Boss",
    },
  },
  {
    id: "executioner",
    tool: "sword",
    name: "Executioner",
    effectByTier: {
      rare: "+10% Crit (+25% cuan & 2x peluang drop saat crit)",
      epic: "+16% Crit (+25% cuan & 2x peluang drop saat crit)",
      mythic: "+24% Crit (+25% cuan & 2x peluang drop saat crit)",
    },
  },
  {
    id: "thorns",
    tool: "armor",
    name: "Thorns",
    effectByTier: {
      rare: "Pantul 25% PvP/Maling & +8% ATK counter Boss",
      epic: "Pantul 35% PvP/Maling & +14% ATK counter Boss",
      mythic: "Pantul 45% PvP/Maling & +22% ATK counter Boss",
    },
  },
  {
    id: "fortress",
    tool: "armor",
    name: "Fortress",
    effectByTier: {
      rare: "-5% Dmg Boss (cap 62%) & +8% DEF PvP/Bounty",
      epic: "-8% Dmg Boss (cap 62%) & +14% DEF PvP/Bounty",
      mythic: "-12% Dmg Boss (cap 62%) & +22% DEF PvP/Bounty",
    },
  },
  {
    id: "sturdy",
    tool: "armor",
    name: "Sturdy Plate",
    effectByTier: {
      rare: "Hemat -35% keausan tempur & diskon -25% .repair",
      epic: "Hemat -50% keausan tempur & diskon -25% .repair",
      mythic: "Hemat -65% keausan tempur & diskon -25% .repair",
    },
  },
  {
    id: "vein_seeker",
    tool: "pickaxe",
    name: "Vein Seeker",
    effectByTier: {
      rare: "+12% drop Emas/Berlian .nebang/.nambang",
      epic: "+22% drop Emas/Berlian & peluang Batu Tempa",
      mythic: "+35% drop Emas/Berlian & peluang Batu Tempa tinggi",
    },
  },
  {
    id: "sturdy",
    tool: "pickaxe",
    name: "Unbreaking",
    effectByTier: {
      rare: "Hemat -35% aus, 12% 2x mineral & diskon -25% .repair",
      epic: "Hemat -50% aus, 22% 2x mineral & diskon -25% .repair",
      mythic: "Hemat -65% aus, 35% 2x mineral & diskon -25% .repair",
    },
  },
  {
    id: "treasure_catch",
    tool: "fishingrod",
    name: "Treasure Catch",
    effectByTier: {
      rare: "+8% Crate/Pakan di .berkebon & .mancing",
      epic: "+14% Crate/Pakan + peluang Ramuan/Kapsul Pet",
      mythic: "+22% Crate/Pakan + peluang tinggi Ramuan/Kapsul Pet",
    },
  },
  {
    id: "abundant_harvest",
    tool: "fishingrod",
    name: "Abundant Harvest",
    effectByTier: {
      rare: "+10% cuan & +1 bahan alam di .berkebon/.mancing",
      epic: "+18% cuan & +2 bahan alam di .berkebon/.mancing",
      mythic: "+28% cuan & +3 bahan alam di .berkebon/.mancing",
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
  evolvedPowerMin: number;
  evolvedPowerMax: number;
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
      evolvedPowerMin: 1_350,
      evolvedPowerMax: 1_750,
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
      evolvedPowerMin: 1_950,
      evolvedPowerMax: 2_550,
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

export interface SoloEndgameBossSpec {
  id: SoloEndgameBossId;
  tier: 7 | 8 | 9;
  label: string;
  bossName: string;
  command: string;
  cooldownKey: string;
  minGearLevel: number;
  powerMin: number;
  powerMax: number;
  hpDamageOnWin: number;
  hpDamageOnLose: number;
  minMoney: number;
  maxMoney: number;
  xp: number;
  crateDrop: CrateType;
  crateDropChance: number;
  fallbackCrate?: CrateType;
  guaranteedCrate: boolean;
  emasMin: number;
  emasMax: number;
  berlianMin: number;
  berlianMax: number;
  guaranteedBatutempa?: number;
  bonusDrops: readonly { id: string; chance: number }[];
}

export const SOLO_ENDGAME_BOSS_SPECS: Record<SoloEndgameBossId, SoloEndgameBossSpec> = {
  titan: {
    id: "titan",
    tier: 7,
    label: "Abyssal Titan",
    bossName: "Abyssal Titan [Tier 7]",
    command: ".fighttitan",
    cooldownKey: "fight_titan",
    minGearLevel: 15,
    powerMin: 1_550,
    powerMax: 1_950,
    hpDamageOnWin: 48,
    hpDamageOnLose: 80,
    minMoney: 14_000_000,
    maxMoney: 22_000_000,
    xp: 2_600,
    crateDrop: "mythic",
    crateDropChance: 0.6,
    guaranteedCrate: false,
    emasMin: 2,
    emasMax: 4,
    berlianMin: 1,
    berlianMax: 2,
    bonusDrops: [
      { id: "ramuanpet", chance: 0.45 },
      { id: "batutempa", chance: 0.25 },
    ],
  },
  monarch: {
    id: "monarch",
    tier: 8,
    label: "Celestial Void Monarch",
    bossName: "Celestial Void Monarch [Tier 8]",
    command: ".fightmonarch",
    cooldownKey: "fight_monarch",
    minGearLevel: 22,
    powerMin: 2_350,
    powerMax: 2_950,
    hpDamageOnWin: 54,
    hpDamageOnLose: 88,
    minMoney: 25_000_000,
    maxMoney: 38_000_000,
    xp: 4_500,
    crateDrop: "legendary",
    crateDropChance: 0.4,
    fallbackCrate: "mythic",
    guaranteedCrate: false,
    emasMin: 3,
    emasMax: 5,
    berlianMin: 1,
    berlianMax: 3,
    bonusDrops: [
      { id: "batutempa", chance: 0.45 },
      { id: "kapsulpet", chance: 0.55 },
      { id: "elixir", chance: 0.4 },
    ],
  },
  overlord: {
    id: "overlord",
    tier: 9,
    label: "Chronos Overlord",
    bossName: "Chronos Overlord [Tier 9]",
    command: ".fightoverlord",
    cooldownKey: "fight_overlord",
    minGearLevel: 27,
    powerMin: 3_350,
    powerMax: 4_100,
    hpDamageOnWin: 60,
    hpDamageOnLose: 95,
    minMoney: 45_000_000,
    maxMoney: 65_000_000,
    xp: 7_200,
    crateDrop: "legendary",
    crateDropChance: 0.85,
    fallbackCrate: "mythic",
    guaranteedCrate: true,
    emasMin: 4,
    emasMax: 6,
    berlianMin: 2,
    berlianMax: 4,
    guaranteedBatutempa: 1,
    bonusDrops: [
      { id: "jampasir", chance: 0.25 },
      { id: "elixir", chance: 0.55 },
      { id: "ramuanpet", chance: 0.65 },
    ],
  },
};

export function normalizeBossFightId(raw?: string): BossFightId | null {
  const clean = (raw ?? "").trim().toLowerCase().replace(/^fight/, "");
  if (clean === "phoenix" || clean === "ponix") return "phonix";
  if (clean === "chronos" || clean === "overlord") return "overlord";
  if (clean === "titan" || clean === "abyssal") return "titan";
  if (clean === "monarch" || clean === "void") return "monarch";
  const pet = normalizePetType(clean);
  if (pet) return pet;
  return null;
}

export function isSoloEndgameBossId(bossId: BossFightId): bossId is SoloEndgameBossId {
  return (SOLO_ENDGAME_BOSS_IDS as readonly string[]).includes(bossId);
}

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
export const PET_KUCING_KORUPSI_CRATE_BONUS = [0.03, 0.05, 0.1, 0.16, 0.22, 0.3] as const;
export const PET_KUCING_BOSS_DROP_BONUS = [0, 0.03, 0.06, 0.1, 0.14, 0.2] as const;
export const PET_KYUBI_BOSS_MONEY_PCT = [0, 6, 12, 20, 28, 38] as const;
export const PET_KYUBI_EXP_MONEY_PCT = [0, 8, 15, 25, 35, 48] as const;
export const PET_KYUBI_ACTIVE_MONEY_PCT = [0, 4, 8, 12, 16, 20] as const;
export const PET_KYUBI_KORUPSI_MONEY_PCT = [2, 4, 8, 12, 16, 20] as const;
export const PET_CENTAUR_VANGUARD_POWER = [0, 25, 55, 110, 200, 340] as const;
export const PET_CENTAUR_HUNGER_DISCOUNT = [0, 4, 8, 12, 18, 25] as const;
export const PET_CENTAUR_WB_FLAT_DMG = [0, 80, 160, 260, 400, 600] as const;
export const PET_CENTAUR_KORUPSI_MONEY_PCT = [2, 4, 6, 8, 10, 12] as const;
export const PET_CENTAUR_JAIL_REDUCTION_MIN = [1, 1, 2, 2, 3, 4] as const;
export const PET_GRIFFIN_BOSS_MIT_PCT = [0, 5, 10, 16, 22, 28] as const;
export const PET_GRIFFIN_EXP_SUPPLY_BONUS = [0, 1, 1, 2, 3, 5] as const;
export const PET_GRIFFIN_UGD_SAVE_CHANCE = [0, 0.12, 0.2, 0.28, 0.36, 0.45] as const;
export const PET_GRIFFIN_KORUPSI_RATE_BONUS = [0.005, 0.01, 0.02, 0.03, 0.04, 0.05] as const;
export const PET_GRIFFIN_OTT_FINE_DISCOUNT_PCT = [4, 7, 10, 13, 16, 18] as const;
export const PET_NAGA_POWER_MULT = [1, 1.06, 1.12, 1.2, 1.28, 1.38] as const;
export const PET_NAGA_MINERAL_BONUS = [0, 1, 2, 3, 4, 6] as const;
export const PET_NAGA_KORUPSI_MONEY_PCT = [2, 3, 5, 7, 9, 12] as const;
export const PET_PHONIX_BOSS_XP_PCT = [0, 10, 20, 35, 50, 70] as const;
export const PET_PHONIX_EXP_XP_PCT = [0, 15, 30, 50, 70, 90] as const;
export const PET_PHONIX_BOSS_MIT_PCT = [0, 6, 12, 20, 25, 32] as const;
export const PET_PHONIX_ACTIVE_XP_PCT = [0, 10, 20, 30, 40, 50] as const;
export const PET_PHONIX_KORUPSI_XP_PCT = [5, 10, 20, 30, 40, 50] as const;
export const PET_PHONIX_OTT_BONUS_XP = [5, 8, 12, 16, 20, 25] as const;
export const PET_PHONIX_REBIRTH_FLARE_CHANCE = [0, 0, 0, 0, 0.25, 0.45] as const;

export interface CorruptionPetSynergy {
  ownedCount: number;
  totalStage: number;
  successRateBonus: number;
  bonusTriggerChance: number;
  tier2Chance: number;
  tier3Chance: number;
  guaranteedMoneyPct: number;
  kyubiMoneyPct: number;
  centaurMoneyPct: number;
  nagaMoneyPct: number;
  kucingCrateBonus: number;
  squadCrateBonus: number;
  totalCrateBonus: number;
  phonixXpPct: number;
  griffinRateBonus: number;
  griffinFineDiscountPct: number;
  centaurJailReductionMin: number;
  phonixOttBonusXp: number;
  nagaOwned: boolean;
  nagaEmasChance: number;
  nagaEmasMax: number;
  nagaBerlianChance: number;
}

/**
 * Menghitung sinergi seluruh pet yang dimiliki untuk .korupsi & .megakorupsi.
 * Setiap spesies yang dimiliki (level > 0) ikut bekerja aktif tanpa terkunci featured pet,
 * dan makin banyak pet / total stage evolusi akan menaikkan peluang sukses maupun peluang jackpot.
 */
export function resolveCorruptionPetSynergy(state: MemberRpgState): CorruptionPetSynergy {
  let ownedCount = 0;
  let totalStage = 0;
  for (const petKey of PET_TYPES) {
    const pet = state.pets[petKey];
    if (pet.level <= 0) continue;
    ownedCount += 1;
    totalStage += clampPetStage(pet.stage);
  }

  const kucingOwned = state.pets.kucing.level > 0;
  const kyubiOwned = state.pets.kyubi.level > 0;
  const centaurOwned = state.pets.centaur.level > 0;
  const griffinOwned = state.pets.griffin.level > 0;
  const nagaOwned = state.pets.naga.level > 0;
  const phonixOwned = state.pets.phonix.level > 0;

  const kucingStage = clampPetStage(state.pets.kucing.stage);
  const kyubiStage = clampPetStage(state.pets.kyubi.stage);
  const centaurStage = clampPetStage(state.pets.centaur.stage);
  const griffinStage = clampPetStage(state.pets.griffin.stage);
  const nagaStage = clampPetStage(state.pets.naga.stage);
  const phonixStage = clampPetStage(state.pets.phonix.stage);

  const griffinRateBonus = griffinOwned ? PET_GRIFFIN_KORUPSI_RATE_BONUS[griffinStage] : 0;
  const squadRateBonus =
    ownedCount > 0 ? Math.min(0.12, ownedCount * 0.015 + totalStage * 0.0015) : 0;
  const successRateBonus = Math.min(0.16, squadRateBonus + griffinRateBonus);

  const bonusTriggerChance =
    ownedCount > 0 ? Math.min(0.8, ownedCount * 0.09 + totalStage * 0.01) : 0;
  const tier2Chance =
    ownedCount > 0 ? Math.min(0.65, ownedCount * 0.075 + totalStage * 0.007) : 0;
  const tier3Chance =
    ownedCount >= 2 || totalStage >= 4
      ? Math.min(0.45, Math.max(0, ownedCount - 1) * 0.065 + totalStage * 0.005)
      : 0;

  const kyubiMoneyPct = kyubiOwned ? PET_KYUBI_KORUPSI_MONEY_PCT[kyubiStage] : 0;
  const centaurMoneyPct = centaurOwned ? PET_CENTAUR_KORUPSI_MONEY_PCT[centaurStage] : 0;
  const nagaMoneyPct = nagaOwned ? PET_NAGA_KORUPSI_MONEY_PCT[nagaStage] : 0;
  const guaranteedMoneyPct = kyubiMoneyPct + centaurMoneyPct + nagaMoneyPct;

  const kucingCrateBonus = kucingOwned ? PET_KUCING_KORUPSI_CRATE_BONUS[kucingStage] : 0;
  const squadCrateBonus =
    ownedCount > 1 || totalStage > 0
      ? Math.min(0.18, Math.max(0, ownedCount - 1) * 0.025 + totalStage * 0.0025)
      : 0;
  const totalCrateBonus = kucingCrateBonus + squadCrateBonus;

  const phonixXpPct = phonixOwned ? PET_PHONIX_KORUPSI_XP_PCT[phonixStage] : 0;
  const griffinFineDiscountPct = griffinOwned
    ? PET_GRIFFIN_OTT_FINE_DISCOUNT_PCT[griffinStage]
    : 0;
  const centaurJailReductionMin = centaurOwned
    ? PET_CENTAUR_JAIL_REDUCTION_MIN[centaurStage]
    : 0;
  const phonixOttBonusXp = phonixOwned ? PET_PHONIX_OTT_BONUS_XP[phonixStage] : 0;

  const nagaEmasChance = nagaOwned ? Math.min(0.6, 0.14 + nagaStage * 0.08) : 0;
  const nagaEmasMax = nagaOwned && nagaStage >= 4 ? 2 : 1;
  const nagaBerlianChance =
    nagaOwned && nagaStage >= 2 ? Math.min(0.28, 0.06 + (nagaStage - 1) * 0.05) : 0;

  return {
    ownedCount,
    totalStage,
    successRateBonus,
    bonusTriggerChance,
    tier2Chance,
    tier3Chance,
    guaranteedMoneyPct,
    kyubiMoneyPct,
    centaurMoneyPct,
    nagaMoneyPct,
    kucingCrateBonus,
    squadCrateBonus,
    totalCrateBonus,
    phonixXpPct,
    griffinRateBonus,
    griffinFineDiscountPct,
    centaurJailReductionMin,
    phonixOttBonusXp,
    nagaOwned,
    nagaEmasChance,
    nagaEmasMax,
    nagaBerlianChance,
  };
}

export interface DungeonPetSynergy {
  griffinMitPct: number;
  phonixMitPct: number;
  phonixXpPct: number;
  kyubiMoneyPct: number;
  kucingDropBonus: number;
  nagaMaterialBonusChance: number;
}

function getOwnedPetStage(state: MemberRpgState, petId: PetType): PetEvolutionStage | 0 {
  const pet = state.pets[petId];
  return pet.level > 0 ? clampPetStage(pet.stage) : 0;
}

/**
 * Sinergi seluruh pet yang dimiliki untuk .dungeon tanpa terkunci 1 featured pet saja:
 * Griffin & Phonix menahan damage, Kyubi menambah uang, Kucing & Naga mendongkrak drop peti/material.
 */
export function resolveDungeonPetSynergy(state: MemberRpgState): DungeonPetSynergy {
  const kucingStage = getOwnedPetStage(state, "kucing");
  const kyubiStage = getOwnedPetStage(state, "kyubi");
  const griffinStage = getOwnedPetStage(state, "griffin");
  const nagaStage = getOwnedPetStage(state, "naga");
  const phonixStage = getOwnedPetStage(state, "phonix");

  return {
    griffinMitPct: griffinStage > 0 ? PET_GRIFFIN_BOSS_MIT_PCT[griffinStage] : 0,
    phonixMitPct: phonixStage > 0 ? PET_PHONIX_BOSS_MIT_PCT[phonixStage] : 0,
    phonixXpPct: phonixStage > 0 ? PET_PHONIX_BOSS_XP_PCT[phonixStage] : 0,
    kyubiMoneyPct: kyubiStage > 0 ? PET_KYUBI_BOSS_MONEY_PCT[kyubiStage] : 0,
    kucingDropBonus: kucingStage > 0 ? PET_KUCING_BOSS_DROP_BONUS[kucingStage] : 0,
    nagaMaterialBonusChance: nagaStage > 0 ? Math.min(0.35, 0.05 + nagaStage * 0.06) : 0,
  };
}

/**
 * Pengali bonus hadiah uang Dungeon berbasis beban Power boss per anggota (effectiveBossPower)
 * dengan kurva diminishing return anti-inflasi hingga cap +280% pada Power >= 5.286.
 */
export function computeDungeonPowerBonusPct(effectiveBossPower: number): number {
  const safePower = Math.max(0, Math.floor(effectiveBossPower));
  const tier1 = Math.min(1_000, safePower) * 0.1;
  const tier2 = Math.max(0, Math.min(2_000, safePower - 1_000)) * 0.05;
  const tier3 = Math.max(0, safePower - 3_000) * 0.035;
  return Math.min(280, Math.round(tier1 + tier2 + tier3));
}

/**
 * Bonus uang Pickaxe / FishingRod seragam hingga Lv.30 (+230% cap anti-inflasi):
 * Lv.1-10 +15%/lv, Lv.11-20 +5%/lv, Lv.21-30 +3%/lv.
 */
export function computeToolGatheringMoneyBonusPct(toolLevel: number): number {
  const safeLv = Math.max(0, Math.min(MAX_TOOL_LEVEL, Math.floor(toolLevel)));
  return (
    Math.min(10, safeLv) * 15 +
    Math.max(0, Math.min(10, safeLv - 10)) * 5 +
    Math.max(0, safeLv - 20) * 3
  );
}

/**
 * Durability Mastery: makin tinggi level alat, makin awet!
 * Lv.1-10: -baseWearUnder11 | Lv.11-20: -3 | Lv.21-30: -2 (atau 0 saat luckyZeroWear).
 * Centaur aktif memangkas keausan tambahan -1 poin (jika masih > 0).
 */
export function computeGearDurabilityWear(
  toolLevel: number,
  baseWearUnder11: number,
  featuredPet: { id: PetType; stage: number } | null,
  luckyZeroWear: boolean,
): number {
  let wearMag: number;
  if (toolLevel >= 21) {
    wearMag = luckyZeroWear ? 0 : 2;
  } else if (toolLevel >= 11) {
    wearMag = 3;
  } else {
    wearMag = Math.max(1, Math.floor(baseWearUnder11));
  }
  if (wearMag > 0 && featuredPet?.id === "centaur" && featuredPet.stage > 0) {
    wearMag = Math.max(1, wearMag - 1);
  }
  return -wearMag;
}

/**
 * Bonus XP aktif dari Phonix (Stage 1-5: +10% s/d +50%) pada aktivitas RPG.
 */
export function applyPhonixActiveXpBonus(baseXp: number, state: MemberRpgState): number {
  const featured = getFeaturedPet(state);
  const pct =
    featured?.id === "phonix" && featured.stage > 0
      ? PET_PHONIX_ACTIVE_XP_PCT[featured.stage]
      : 0;
  return pct > 0 ? Math.round((baseXp * (100 + pct)) / 100) : baseXp;
}

/**
 * Resolusi penyelamatan HP fatal (mencegah UGD) dari:
 * 1) Set Resonance (Master Lv.20+ / Mythic Lv.30) bila menang tipis
 * 2) Rebirth Flare Phonix (Stage 4-5: pulih +25 HP)
 * 3) Perisai Griffin (Stage 1-5: bertahan di 5 HP)
 */
export function resolveFatalHpSurvival(
  rawHpAfter: number,
  won: boolean,
  state: MemberRpgState,
  rollChance: (chance: number) => boolean,
): { hpAfter: number; survivalNote: string | null } {
  if (rawHpAfter > 0) {
    return { hpAfter: rawHpAfter, survivalNote: null };
  }
  const resonance = resolveSetResonance(state);
  if (won && resonance.ugdShieldHp > 0) {
    return {
      hpAfter: resonance.ugdShieldHp,
      survivalNote: `🛡️ ${resonance.label ?? "Set Resonance"} (+${String(resonance.ugdShieldHp)} HP anti-UGD)`,
    };
  }
  const featured = getFeaturedPet(state);
  if (featured?.id === "phonix" && featured.stage >= 4) {
    const chance = PET_PHONIX_REBIRTH_FLARE_CHANCE[featured.stage];
    if (chance > 0 && rollChance(chance)) {
      return {
        hpAfter: 25,
        survivalNote: "🔥 Rebirth Flare Phonix (+25 HP selamat dari UGD)",
      };
    }
  }
  if (featured?.id === "griffin" && featured.stage > 0) {
    const chance = PET_GRIFFIN_UGD_SAVE_CHANCE[featured.stage];
    if (chance > 0 && rollChance(chance)) {
      return {
        hpAfter: 5,
        survivalNote: "🦅 Perisai Griffin (+5 HP blok UGD)",
      };
    }
  }
  return { hpAfter: 0, survivalNote: null };
}

/**
 * Quote perbaikan alat terpadu: mendukung diskon Set Resonance, Team Pet Synergy,
 * serta Sturdy Plate / Unbreaking (-25% biaya uang & material).
 */
export function computeToolRepairQuote(
  toolId: ToolType,
  level: number,
  durability: number,
  state?: MemberRpgState,
): { moneyCost: bigint; materials: Record<string, number>; moneyDiscountPct: number } {
  const deficit = Math.max(0, 100 - Math.max(0, Math.min(100, Math.floor(durability))));
  if (level <= 0 || deficit === 0) {
    return { moneyCost: 0n, materials: {}, moneyDiscountPct: 0 };
  }
  const baseMoneyCost = BigInt(Math.max(150_000, level * deficit * 4_500));
  const baseMatQty = Math.max(1, Math.ceil(deficit / 25));
  const matId =
    toolId === "pickaxe" || toolId === "fishingrod"
      ? "kayu"
      : level >= 4
        ? "besi"
        : "batu";

  if (!state) {
    return { moneyCost: baseMoneyCost, materials: { [matId]: baseMatQty }, moneyDiscountPct: 0 };
  }

  const resonance = resolveSetResonance(state);
  const teamSynergy = computeTeamPetSynergy(state);
  const toolSturdy = state.tools[toolId].enchant?.id === "sturdy";
  const moneyDiscountPct = Math.min(
    75,
    resonance.repairDiscountPct +
      teamSynergy.repairDiscountPct +
      (toolSturdy ? ENCHANT_STURDY_REPAIR_DISCOUNT_PCT : 0),
  );
  const discountedMoney =
    moneyDiscountPct > 0
      ? (baseMoneyCost * BigInt(100 - moneyDiscountPct)) / 100n
      : baseMoneyCost;
  const matQty = toolSturdy
    ? Math.max(1, Math.floor((baseMatQty * (100 - ENCHANT_STURDY_REPAIR_DISCOUNT_PCT)) / 100))
    : baseMatQty;

  return {
    moneyCost: discountedMoney > 50_000n ? discountedMoney : 50_000n,
    materials: { [matId]: matQty },
    moneyDiscountPct,
  };
}

function buildStageCost(tier: number, stage: PetEvolutionStage): {
  costMoney: bigint;
  materials: Record<string, number>;
} {
  if (stage === 0) {
    return { costMoney: 0n, materials: {} };
  }
  if (stage === 1) {
    return {
      costMoney: BigInt(tier) * 4_000_000n,
      materials: { emas: 2 + tier, ramuanpet: 1 },
    };
  }
  if (stage === 2) {
    return {
      costMoney: BigInt(tier) * 10_000_000n,
      materials: { emas: 4 + tier, berlian: 1 + Math.floor(tier / 2), ramuanpet: 2 },
    };
  }
  if (stage === 3) {
    return {
      costMoney: BigInt(tier) * 25_000_000n,
      materials: { emas: 7 + tier * 2, berlian: 3 + Math.floor(tier / 2), ramuanpet: 3 },
    };
  }
  if (stage === 4) {
    return {
      costMoney: BigInt(tier) * 55_000_000n,
      materials: { emas: 12 + tier * 3, berlian: 6 + tier * 2, ramuanpet: 5 },
    };
  }
  return {
    costMoney: BigInt(tier) * 110_000_000n,
    materials: { emas: 20 + tier * 4, berlian: 12 + tier * 3, ramuanpet: 9 },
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
      "Evolusi di Lv.10 untuk +Drop Pet, Peti Ekspedisi, & Loot Harian",
      "+3% drop Pet | +5% Peti Ekspedisi/.adventure & ekstra nambang",
      "+6% drop Pet | +10% Peti Ekspedisi/.adventure & ekstra nambang",
      "+10% drop Pet | +16% Peti + Alkemis Ekspedisi/.adventure",
      "+14% drop Pet | +22% Peti + Alkemis Ekspedisi/.adventure",
      "+20% drop Pet | +30% Peti + Alkemis Ekspedisi/.adventure",
    ],
  },
  kyubi: {
    title: "Pesona Keberuntungan",
    perkSummaryByStage: [
      "Evolusi di Lv.10 untuk +Cuan Ekspedisi, Boss, & Kerja/Gather",
      "+6% Boss/Dungeon | +8% Ekspedisi | +4% Cuan Kerja/Gather",
      "+12% Boss/Dungeon | +15% Ekspedisi | +8% Cuan Kerja/Gather",
      "+20% Boss/Dungeon | +25% Ekspedisi | +12% Cuan Kerja/Gather",
      "+28% Boss/Dungeon | +35% Ekspedisi | +16% Cuan Kerja/Gather",
      "+38% Boss/Dungeon | +48% Ekspedisi | +20% Cuan Kerja/Gather",
    ],
  },
  centaur: {
    title: "Serbuan Vanguard",
    perkSummaryByStage: [
      "Evolusi di Lv.10 untuk +ATK, World Boss, & Hemat Durability",
      "+25 Power | +80 Dmg World Boss | -1 Aus Tempur",
      "+55 Power | +160 Dmg World Boss | -1 Aus Tempur",
      "+110 Power | +260 Dmg World Boss | -1 Aus Tempur",
      "+200 Power | +400 Dmg World Boss | -1 Aus Tempur",
      "+340 Power | +600 Dmg World Boss | -1 Aus Tempur",
    ],
  },
  griffin: {
    title: "Perisai Angin Langit",
    perkSummaryByStage: [
      "Evolusi di Lv.10 untuk -Damage & Blok UGD + Ekstra Supply",
      "-5% Dmg Boss/Adv | 12% Blok UGD | +1 Supply Ekspedisi",
      "-10% Dmg Boss/Adv | 20% Blok UGD | +1 Supply Ekspedisi",
      "-16% Dmg Boss/Adv | 28% Blok UGD | +2 Supply + Alkemis",
      "-22% Dmg Boss/Adv | 36% Blok UGD | +3 Supply + Alkemis",
      "-28% Dmg Boss/Adv | 45% Blok UGD | +5 Supply + Alkemis",
    ],
  },
  naga: {
    title: "Napas Api Purba",
    perkSummaryByStage: [
      "Evolusi di Lv.10 untuk +Power Naga & Emas/Berlian Harian",
      "+6% Power Semua Combat | Ekstra Mineral .nambang/.nebang",
      "+12% Power Semua Combat | Ekstra Mineral .nambang/.nebang",
      "+20% Power Semua Combat | +Emas/Berlian & Alkemis",
      "+28% Power Semua Combat | +Emas/Berlian & Alkemis",
      "+38% Power Semua Combat | +Emas/Berlian & Alkemis Maks",
    ],
  },
  phonix: {
    title: "Api Abadi Rebirth",
    perkSummaryByStage: [
      "Evolusi di Lv.10 untuk +XP RPG, -Damage, & Rebirth Flare",
      "+10% XP RPG | -6% Dmg Boss/Adv | +15% XP Ekspedisi",
      "+20% XP RPG | -12% Dmg Boss/Adv | +30% XP Ekspedisi",
      "+30% XP RPG | -20% Dmg Boss/Adv | +50% XP Ekspedisi",
      "+40% XP RPG | -25% Dmg | 25% Rebirth Flare (+25 HP anti-UGD)",
      "+50% XP RPG | -32% Dmg | 45% Rebirth Flare (+25 HP anti-UGD)",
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
  if (safeLv < 20) return 3_000 + (safeLv - 10) * 300; // 3-5 ramuan (@1.250 EXP)
  if (safeLv < 30) return 6_500 + (safeLv - 20) * 550; // 5-8 ramuan (@1.500 EXP)
  if (safeLv < 40) return 12_500 + (safeLv - 30) * 850; // 7-11 ramuan (@1.900 EXP)
  return 21_500 + (safeLv - 40) * 1_200; // 9-14 ramuan (@2.400 EXP)
}

/**
 * EXP per 1 Ramuan Kuat Pet pada level pet saat ini.
 * Null berarti < Lv.10 (+1 Level instan), Lv.10+ memberi EXP terukur
 * sehingga Lv.1->50 membutuhkan 320 ramuan secara seimbang.
 */
export function getRamuanExpPerBottle(level: number): number | null {
  const safeLv = Math.max(1, Math.floor(level));
  if (safeLv < 10) return null;
  if (safeLv < 20) return 1_250;
  if (safeLv < 30) return 1_500;
  if (safeLv < 40) return 1_900;
  return 2_400;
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
    minLevel: 20,
    desc: "Rubah berekor sembilan penuh hoki",
  },
  {
    id: "centaur",
    label: "Centaur Ksatria",
    price: 80_000_000n,
    minLevel: 55,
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
    minLevel: 12,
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
    minLevel: 40,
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
