import { type CrateType, type PetType } from "../rpgState";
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
    minMoney: 120_000,
    maxMoney: 190_000,
    xp: 30,
    petChance: 0.12,
    petPool: ["kucing", "kyubi"],
    itemRolls: 1,
    itemPool: [
      { id: "potion", min: 3, max: 6 },
      { id: "kayu", min: 4, max: 8 },
      { id: "batu", min: 4, max: 7 },
      { id: "makananpet", min: 3, max: 6 },
    ],
  },
  uncommon: {
    id: "uncommon",
    label: "Uncommon Crate",
    minMoney: 350_000,
    maxMoney: 580_000,
    xp: 75,
    petChance: 0.2,
    petPool: ["kucing", "kyubi", "centaur"],
    itemRolls: 1,
    itemPool: [
      { id: "besi", min: 6, max: 10 },
      { id: "emas", min: 2, max: 4 },
      { id: "makananpet", min: 10, max: 16 },
      { id: "ramuanpet", min: 4, max: 6 },
    ],
  },
  mythic: {
    id: "mythic",
    label: "Mythic Crate",
    minMoney: 1_000_000,
    maxMoney: 1_650_000,
    xp: 180,
    petChance: 0.32,
    petPool: ["centaur", "griffin", "naga"],
    itemRolls: 2,
    itemPool: [
      { id: "emas", min: 4, max: 6 },
      { id: "berlian", min: 1, max: 2 },
      { id: "ramuanpet", min: 8, max: 14 },
      { id: "potion", min: 18, max: 30 },
    ],
  },
  legendary: {
    id: "legendary",
    label: "Legendary Crate",
    minMoney: 3_000_000,
    maxMoney: 4_800_000,
    xp: 380,
    petChance: 0.5,
    petPool: ["griffin", "naga", "phonix"],
    itemRolls: 2,
    itemPool: [
      { id: "berlian", min: 4, max: 7 },
      { id: "emas", min: 10, max: 16 },
      { id: "ramuanpet", min: 20, max: 35 },
      { id: "makananpet", min: 50, max: 80 },
    ],
  },
};
