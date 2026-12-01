import { type PetType, type CrateType } from "../rpgState";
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
    minMoney: 120_000,
    maxMoney: 180_000,
    xp: 180,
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
    minMoney: 180_000,
    maxMoney: 280_000,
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
    minMoney: 280_000,
    maxMoney: 420_000,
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
    minMoney: 420_000,
    maxMoney: 620_000,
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
      minTriggerPower: 1_450,
      evolvedPowerMin: 1_350,
      evolvedPowerMax: 1_750,
    },
    hpDamageOnWin: 42,
    hpDamageOnLose: 68,
    minMoney: 620_000,
    maxMoney: 920_000,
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
      minTriggerPower: 2_050,
      evolvedPowerMin: 1_950,
      evolvedPowerMax: 2_550,
    },
    hpDamageOnWin: 48,
    hpDamageOnLose: 78,
    minMoney: 900_000,
    maxMoney: 1_350_000,
    xp: 1_000,
    crateDrop: "legendary",
    crateDropChance: 0.2,
    petDropChance: 0.12,
  },
};
