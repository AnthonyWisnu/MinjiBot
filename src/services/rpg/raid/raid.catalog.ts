import type { BuffKey, CrateType, SkillKey } from "../rpgState";

export interface WorldBossSpec {
  id: string;
  name: string;
  title: string;
  maxHp: number;
  rewardPool: bigint;
  baseXp: number;
  crateDrop: CrateType;
}

export const WORLD_BOSS_CATALOG: readonly WorldBossSpec[] = [
  {
    id: "naga_obsidian",
    name: "Naga Obsidian Purba",
    title: "Penguasa Kawah Gelap",
    maxHp: 75_000,
    rewardPool: 4_000_000n,
    baseXp: 420,
    crateDrop: "mythic",
  },
  {
    id: "titan_petir",
    name: "Titan Petir Langit",
    title: "Penjaga Badai Abadi",
    maxHp: 100_000,
    rewardPool: 5_800_000n,
    baseXp: 540,
    crateDrop: "mythic",
  },
  {
    id: "leviathan_palung",
    name: "Leviathan Palung Gelap",
    title: "Monster Samudra Dalam",
    maxHp: 130_000,
    rewardPool: 7_800_000n,
    baseXp: 680,
    crateDrop: "mythic",
  },
  {
    id: "kaisar_iblis",
    name: "Kaisar Iblis Kawah Merah",
    title: "Tiran Neraka Api",
    maxHp: 165_000,
    rewardPool: 10_000_000n,
    baseXp: 850,
    crateDrop: "legendary",
  },
  {
    id: "mecha_kraken",
    name: "Mecha Kraken Cyber",
    title: "Mesin Penghancur Kota",
    maxHp: 205_000,
    rewardPool: 12_500_000n,
    baseXp: 1_050,
    crateDrop: "legendary",
  },
  {
    id: "dewa_phoenix",
    name: "Dewa Phoenix Abadi",
    title: "Burung Api Legendaris",
    maxHp: 250_000,
    rewardPool: 15_000_000n,
    baseXp: 1_300,
    crateDrop: "legendary",
  },
] as const;

export interface SkillSpec {
  key: SkillKey;
  label: string;
  effect: string;
}

export const SKILL_SPECS: Record<SkillKey, SkillSpec> = {
  str: {
    key: "str",
    label: "Strength (STR)",
    effect: "+Power tempur diminishing hingga +100% (Lv.150) & +Dmg World Boss",
  },
  agi: {
    key: "agi",
    label: "Agility (AGI)",
    effect: "+0..28% Crit/Dodge Boss, PvP & Bounty (cap Crit total 60%)",
  },
  luk: {
    key: "luk",
    label: "Luck (LUK)",
    effect: "+0..65% bonus panen ladang ekstra & pengali Crit Boss",
  },
  int: {
    key: "int",
    label: "Intelligence (INT)",
    effect: "+0..25% bonus XP Raid Boss, Ladang & Bounty",
  },
  cha: {
    key: "cha",
    label: "Charisma (CHA)",
    effect: "+0..35% harga jual panen komoditas (.jualsemua, CHA+Jimat maks +40%)",
  },
};

export interface FarmCropSpec {
  id: string;
  label: string;
  minLevel: number;
  seedPrice: bigint;
  growMinutes: number;
  minYield: number;
  maxYield: number;
  baseMarketPrice: bigint;
  seedOffset: number;
}

export const FARM_CROP_CATALOG: readonly FarmCropSpec[] = [
  {
    id: "padi",
    label: "Padi Organik",
    minLevel: 1,
    seedPrice: 15_000n,
    growMinutes: 120,
    minYield: 3,
    maxYield: 5,
    baseMarketPrice: 8_000n,
    seedOffset: 101,
  },
  {
    id: "jagung",
    label: "Jagung Manis",
    minLevel: 5,
    seedPrice: 30_000n,
    growMinutes: 150,
    minYield: 3,
    maxYield: 5,
    baseMarketPrice: 15_000n,
    seedOffset: 211,
  },
  {
    id: "kopi",
    label: "Biji Kopi Gayo",
    minLevel: 15,
    seedPrice: 70_000n,
    growMinutes: 180,
    minYield: 3,
    maxYield: 6,
    baseMarketPrice: 32_000n,
    seedOffset: 307,
  },
  {
    id: "kakao",
    label: "Kakao Premium",
    minLevel: 35,
    seedPrice: 150_000n,
    growMinutes: 240,
    minYield: 3,
    maxYield: 6,
    baseMarketPrice: 65_000n,
    seedOffset: 409,
  },
  {
    id: "sawit",
    label: "Sawit Emas",
    minLevel: 70,
    seedPrice: 250_000n,
    growMinutes: 300,
    minYield: 4,
    maxYield: 7,
    baseMarketPrice: 100_000n,
    seedOffset: 521,
  },
  {
    id: "truffle",
    label: "Truffle Hitam",
    minLevel: 120,
    seedPrice: 400_000n,
    growMinutes: 360,
    minYield: 3,
    maxYield: 6,
    baseMarketPrice: 205_000n,
    seedOffset: 631,
  },
] as const;

export const FARM_CROP_MAP = new Map<string, FarmCropSpec>(FARM_CROP_CATALOG.map((c) => [c.id, c]));

export interface BlackMarketBuffSpec {
  id: BuffKey;
  itemKey: string;
  label: string;
  price: bigint;
  durationMinutes: number;
  effect: string;
}

export const BLACK_MARKET_CATALOG: readonly BlackMarketBuffSpec[] = [
  {
    id: "jamukuat",
    itemKey: "bm_jamukuat",
    label: "Jamu Kuat Sakti",
    price: 450_000n,
    durationMinutes: 60,
    effect: "+25% Combat Power & damage World Boss selama 60 menit",
  },
  {
    id: "jimatcuan",
    itemKey: "bm_jimatcuan",
    label: "Jimat Cuan Maut",
    price: 600_000n,
    durationMinutes: 60,
    effect: "+25% uang hadiah World Boss & jual panen ladang selama 60 menit",
  },
  {
    id: "ramuanxp",
    itemKey: "bm_ramuanxp",
    label: "Ramuan Fokus XP",
    price: 500_000n,
    durationMinutes: 60,
    effect: "+50% bonus XP dari World Boss, Ladang & Bounty selama 60 menit",
  },
  {
    id: "perisaibaja",
    itemKey: "bm_perisaibaja",
    label: "Perisai Baja Hitam",
    price: 500_000n,
    durationMinutes: 60,
    effect: "-35% damage HP saat Raid Boss & +25% pertahanan saat diburu Bounty",
  },
] as const;

export const BLACK_MARKET_MAP = new Map<BuffKey, BlackMarketBuffSpec>(
  BLACK_MARKET_CATALOG.map((b) => [b.id, b]),
);
