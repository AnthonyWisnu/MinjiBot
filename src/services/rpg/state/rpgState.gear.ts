import type {
  CrateType,
  ToolType,
  PetType,
  SoloEndgameBossId,
  BossFightId,
  PetEvolutionStage,
  ToolEnchantId,
  ToolEnchantState,
  SkillKey,
  BuffKey,
} from "./rpgState.types";

export const MAX_PLAYER_HP = 100;

export const MAX_TOOL_LEVEL = 50;

export const ENCHANT_MIN_TOOL_LEVEL = 20;

export const DIVINE_ENCHANT_MIN_TOOL_LEVEL = 40;

export const MAX_PET_LEVEL = 50;

export const MAX_PET_STAGE: PetEvolutionStage = 5;

export const PET_STAGE_POWER_MULTIPLIERS: readonly [
  number,
  number,
  number,
  number,
  number,
  number,
] = [1, 1.3, 1.65, 2.15, 2.75, 3.5];

export const VALID_TOOL_ENCHANT_IDS = new Set<ToolEnchantId>([
  "vampiric",
  "boss_slayer",
  "executioner",
  "chrono_edge",
  "soul_breaker",
  "thorns",
  "fortress",
  "sturdy",
  "phoenix_ward",
  "aegis_sultan",
  "vein_seeker",
  "midas_touch",
  "treasure_catch",
  "abundant_harvest",
  "alchemist_tide",
]);

export function parseToolEnchant(raw: unknown, toolLevel = MAX_TOOL_LEVEL): ToolEnchantState | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const id = typeof rec.id === "string" ? rec.id.trim().toLowerCase() : "";
  const tier = typeof rec.tier === "string" ? rec.tier.trim().toLowerCase() : "";
  if (
    VALID_TOOL_ENCHANT_IDS.has(id as ToolEnchantId) &&
    (tier === "rare" || tier === "epic" || tier === "mythic" || tier === "divine")
  ) {
    const resolvedTier = tier === "divine" && toolLevel < DIVINE_ENCHANT_MIN_TOOL_LEVEL ? "mythic" : tier;
    return { id: id as ToolEnchantId, tier: resolvedTier };
  }
  return null;
}

export function clampPetStage(raw: unknown): PetEvolutionStage {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return 0;
  const clamped = Math.max(0, Math.min(MAX_PET_STAGE, Math.floor(raw)));
  if (clamped === 1 || clamped === 2 || clamped === 3 || clamped === 4 || clamped === 5) {
    return clamped;
  }
  return 0;
}

export function getPetPowerMultiplier(stage?: number): number {
  return PET_STAGE_POWER_MULTIPLIERS[clampPetStage(stage)];
}

export function calculateFeaturedPetPower(level: number, stage?: number): number {
  const safeLevel = Math.max(0, Math.floor(level));
  if (safeLevel <= 0) return 0;
  const base = Math.min(20, safeLevel) * 25 + Math.max(0, safeLevel - 20) * 15;
  return Math.round(base * getPetPowerMultiplier(stage));
}

export const SKILL_KEYS: readonly SkillKey[] = ["str", "agi", "luk", "int", "cha"] as const;

export const BUFF_KEYS: readonly BuffKey[] = [
  "jamukuat",
  "jimatcuan",
  "ramuanxp",
  "perisaibaja",
] as const;

export const MAX_SKILL_STAT = 150;

export const MAX_FARM_PLOTS = 6;

export const CRATE_TYPES: readonly CrateType[] = [
  "common",
  "uncommon",
  "mythic",
  "legendary",
] as const;

export const TOOL_TYPES: readonly ToolType[] = ["sword", "armor", "pickaxe", "fishingrod"] as const;

export const PET_TYPES: readonly PetType[] = [
  "kucing",
  "kyubi",
  "centaur",
  "griffin",
  "naga",
  "phonix",
] as const;

export const SOLO_ENDGAME_BOSS_IDS: readonly SoloEndgameBossId[] = [
  "titan",
  "monarch",
  "overlord",
  "chrono_warden",
  "celestial_sovereign",
] as const;

export const BOSS_FIGHT_IDS: readonly BossFightId[] = [
  ...PET_TYPES,
  ...SOLO_ENDGAME_BOSS_IDS,
] as const;
