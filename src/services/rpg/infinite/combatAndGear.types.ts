import type { BossFightId } from "../rpgCatalog";
import type { CrateType, PetEvolutionStage, PetType, ToolEnchantId, ToolEnchantTier, ToolType } from "../rpgState";

export interface EnchantOverviewEntry {
  id: ToolType;
  label: string;
  level: number;
  durability: number;
  eligible: boolean;
  currentEnchantTag: string | null;
  currentEnchantEffect: string | null;
  availableEnchants: {
    id: ToolEnchantId;
    name: string;
    rareEffect: string;
    epicEffect: string;
    mythicEffect: string;
    divineEffect: string;
  }[];
}

export interface EnchantOverviewResult {
  minToolLevel: number;
  divineMinToolLevel: number;
  pityCount: number;
  pityThreshold: number;
  costMoney: bigint;
  materials: Record<string, number>;
  forgeStoneCount: number;
  moneyBalance: bigint;
  items: Record<string, number>;
  tools: EnchantOverviewEntry[];
}

export interface EnchantToolResult {
  toolId: ToolType;
  toolLabel: string;
  toolLevel: number;
  enchantId: ToolEnchantId;
  enchantName: string;
  tier: ToolEnchantTier;
  tierLabel: string;
  tag: string;
  effect: string;
  previousEnchantTag: string | null;
  usedForgeStone: boolean;
  pityTriggered: boolean;
  pityCountAfter: number;
  moneySpent: bigint;
  materialsSpent: Record<string, number>;
  xpGained: number;
  currentMoney: bigint;
}

export interface OpenCrateResult {
  crate: CrateType;
  crateLabel: string;
  openedCount: number;
  moneyGained: bigint;
  xpGained: number;
  itemsGained: Record<string, number>;
  petsGained: { pet: PetType; petLabel: string; newLevel: number; unlocked: boolean }[];
  currentMoney: bigint;
}

export interface PetCareResult {
  mode: "feed" | "ramuan";
  pet: PetType;
  petLabel: string;
  stage: PetEvolutionStage;
  oldLevel: number;
  newLevel: number;
  exp: number;
  expGained: number;
  neededExp: number;
  hunger: number;
  usedCount: number;
  requestedCount: number;
  stoppedAtMax: boolean;
  remainingSupply: number;
  readyEvoName: string | null;
}

export interface ToolRepairEntry {
  toolId: ToolType;
  toolLabel: string;
  level: number;
  durabilityBefore: number;
  durabilityAfter: number;
  moneyCost: bigint;
  materialsUsed: Record<string, number>;
}

export interface ToolRepairResult {
  repaired: ToolRepairEntry[];
  totalMoneyCost: bigint;
  totalMaterialsUsed: Record<string, number>;
  currentMoney: bigint;
}

export interface BossFightResult {
  bossId: BossFightId;
  bossName: string;
  tierLabel?: string;
  evolved: boolean;
  evolvedFrom: string | null;
  autoWon: boolean;
  won: boolean;
  playerPower: number;
  bossPower: number;
  hpLost: number;
  hpAfter: number;
  moneyGained: bigint;
  xpGained: number;
  crateGained: CrateType | null;
  materialsGained?: Record<string, number>;
  petDropped: boolean;
  petNewLevel: number;
  petDisplayName: string;
  perkNote: string | null;
  currentMoney: bigint;
  swordDurabilityAfter: number;
  armorDurabilityAfter: number;
  vampiricHealed?: number;
  enchantNote?: string | null;
}

export interface SoloBossOverviewEntry {
  id: BossFightId;
  command: string;
  bossName: string;
  tierLabel: string;
  powerRange: string;
  minGearLevel: number | null;
  requirementsLabel?: string;
  cooldownLabel: string;
  remainingMs: number;
  eligible: boolean;
}

export interface SoloBossOverviewResult {
  playerPower: number;
  swordLevel: number;
  armorLevel: number;
  bosses: SoloBossOverviewEntry[];
}
