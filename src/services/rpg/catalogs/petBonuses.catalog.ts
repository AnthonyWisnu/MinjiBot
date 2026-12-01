import { type PetType, type PetEvolutionStage } from "../rpgState";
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
export const PET_GRIFFIN_UGD_SAVE_CHANCE = [0, 0.12, 0.18, 0.24, 0.3, 0.35] as const;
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
export const PET_PHONIX_REBIRTH_FLARE_CHANCE = [0, 0, 0, 0, 0.25, 0.35] as const;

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
