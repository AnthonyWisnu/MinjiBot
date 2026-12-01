import type { CorruptionPetSynergy, PetEggTier } from "../rpgCatalog";
import type { CrateType, PetEvolutionStage, PetType, ToolType } from "../rpgState";

export interface InventorySnapshot {
  hp: number;
  maxHp: number;
  level: number;
  moneyBalance: bigint;
  bankBalance: bigint;
  ugdRemainingMs: number;
  tools: {
    id: ToolType;
    label: string;
    level: number;
    durability: number;
    enchantTag?: string;
    enchantEffect?: string | null;
  }[];
  crates: { id: CrateType; count: number }[];
  items: { id: string; label: string; count: number; sellPrice: bigint }[];
}

export interface PetPenSnapshot {
  activePetId: PetType | null;
  pets: {
    id: PetType;
    label: string;
    baseLabel: string;
    level: number;
    stage: PetEvolutionStage;
    exp: number;
    neededExp: number;
    hunger: number;
    power: number;
    perkTitle: string;
    perkSummary: string;
    nextEvoName: string | null;
    nextEvoMinLevel: number | null;
    readyToEvolve: boolean;
  }[];
  foodCount: number;
  elixirCount: number;
  corruptionSynergy: CorruptionPetSynergy;
  expedition: {
    pet: PetType;
    petLabel: string;
    zoneName: string;
    remainingMs: number;
    ready: boolean;
  } | null;
}

export interface PetEvolutionOverviewEntry {
  id: PetType;
  owned: boolean;
  level: number;
  stage: PetEvolutionStage;
  currentName: string;
  currentPower: number;
  perkTitle: string;
  currentPerk: string;
  stages: {
    stage: PetEvolutionStage;
    name: string;
    minPetLevel: number;
    costMoney: bigint;
    materials: Record<string, number>;
    powerMultiplier: number;
    perkSummary: string;
  }[];
  nextStage: {
    stage: PetEvolutionStage;
    name: string;
    minPetLevel: number;
    costMoney: bigint;
    materials: Record<string, number>;
    readyByLevel: boolean;
    readyAllRequirements: boolean;
  } | null;
}

export interface PetEvolutionOverviewResult {
  moneyBalance: bigint;
  items: Record<string, number>;
  entries: PetEvolutionOverviewEntry[];
}

export interface PetEvolutionResult {
  pet: PetType;
  oldName: string;
  newName: string;
  oldStage: PetEvolutionStage;
  newStage: PetEvolutionStage;
  petLevel: number;
  oldPower: number;
  newPower: number;
  perkTitle: string;
  perkSummary: string;
  moneySpent: bigint;
  materialsSpent: Record<string, number>;
  xpGained: number;
  currentMoney: bigint;
}

export interface PetAdoptResult {
  pet: PetType;
  petLabel: string;
  pricePaid: bigint;
  xpGained: number;
  currentMoney: bigint;
}

export interface PetEggHatchResult {
  tier: PetEggTier;
  eggLabel: string;
  pricePaid: bigint;
  pet: PetType;
  petLabel: string;
  outcome: "unlocked" | "leveled_up" | "max_compensated";
  oldLevel: number;
  newLevel: number;
  bonusItems: Record<string, number>;
  xpGained: number;
  currentMoney: bigint;
}

export interface PetExpeditionStatus {
  active: {
    pet: PetType;
    petLabel: string;
    petLevel: number;
    zoneName: string;
    remainingMs: number;
    ready: boolean;
  } | null;
  ownedPets: { id: PetType; label: string; level: number; hunger: number }[];
}

export interface PetExpeditionStartResult {
  pet: PetType;
  petLabel: string;
  petLevel: number;
  zoneName: string;
  durationMs: number;
  hungerAfter: number;
}

export interface ChooseActivePetResult {
  petId: PetType;
  petLabel: string;
  level: number;
  hunger: number;
  hungerWeakened: boolean;
}

export interface PetExpeditionClaimResult {
  pet: PetType;
  petLabel: string;
  zoneName: string;
  moneyGained: bigint;
  xpGained: number;
  itemsFound: Record<string, number>;
  crateFound: CrateType | null;
  petExpGained: number;
  petOldLevel: number;
  petNewLevel: number;
  currentMoney: bigint;
}
