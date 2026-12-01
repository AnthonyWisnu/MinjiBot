import { type ToolEnchantId, type ToolType, type ToolEnchantTier } from "../rpgState";

export interface ToolEnchantSpec {
  id: ToolEnchantId;
  tool: ToolType;
  name: string;
  effectByTier: Record<ToolEnchantTier, string>;
}

export const TOOL_ENCHANT_MONEY_COST = 2_500_000n;
export const TOOL_ENCHANT_MATERIALS: Record<string, number> = { emas: 4, berlian: 1 };
export const ENCHANT_DIVINE_PITY_THRESHOLD = 10;

export const TOOL_ENCHANT_TIER_LABELS: Record<ToolEnchantTier, string> = {
  rare: "Rare",
  epic: "Epic",
  mythic: "Mythic",
  divine: "Divine",
};

export const ENCHANT_VAMPIRIC_HEAL: Record<ToolEnchantTier, number> = {
  rare: 5,
  epic: 9,
  mythic: 13,
  divine: 18,
};

export const ENCHANT_BOSS_SLAYER_PCT: Record<ToolEnchantTier, number> = {
  rare: 12,
  epic: 22,
  mythic: 35,
  divine: 48,
};

export const ENCHANT_BOSS_SLAYER_WB_CAP_PCT: Record<ToolEnchantTier, number> = {
  rare: 15,
  epic: 28,
  mythic: 45,
  divine: 60,
};

export const ENCHANT_EXECUTIONER_CRIT: Record<ToolEnchantTier, number> = {
  rare: 0.08,
  epic: 0.14,
  mythic: 0.2,
  divine: 0.28,
};

export const ENCHANT_EXECUTIONER_MONEY_PCT = 25;

export const ENCHANT_CHRONO_EDGE_CD_PCT: Record<ToolEnchantTier, number> = {
  rare: 10,
  epic: 16,
  mythic: 22,
  divine: 30,
};

export const ENCHANT_CHRONO_EDGE_POWER_PCT: Record<ToolEnchantTier, number> = {
  rare: 6,
  epic: 10,
  mythic: 15,
  divine: 22,
};

export const ENCHANT_SOUL_BREAKER_POWER_PCT: Record<ToolEnchantTier, number> = {
  rare: 10,
  epic: 18,
  mythic: 26,
  divine: 36,
};

export const ENCHANT_SOUL_BREAKER_PVP_PEN_PCT: Record<ToolEnchantTier, number> = {
  rare: 10,
  epic: 16,
  mythic: 22,
  divine: 30,
};

export const ENCHANT_THORNS_PCT: Record<ToolEnchantTier, number> = {
  rare: 20,
  epic: 30,
  mythic: 40,
  divine: 50,
};

export const ENCHANT_THORNS_BOSS_DMG_PCT: Record<ToolEnchantTier, number> = {
  rare: 8,
  epic: 14,
  mythic: 22,
  divine: 30,
};

export const ENCHANT_PHOENIX_WARD_SAVE_CHANCE: Record<ToolEnchantTier, number> = {
  rare: 0.12,
  epic: 0.2,
  mythic: 0.28,
  divine: 0.35,
};

export const ENCHANT_PHOENIX_WARD_HEAL: Record<ToolEnchantTier, number> = {
  rare: 20,
  epic: 25,
  mythic: 30,
  divine: 35,
};

export const ENCHANT_AEGIS_SULTAN_LOSS_CUT_PCT: Record<ToolEnchantTier, number> = {
  rare: 20,
  epic: 30,
  mythic: 40,
  divine: 50,
};

export const ENCHANT_STURDY_REPAIR_DISCOUNT_PCT = 25;

export const ENCHANT_VEIN_BONUS: Record<ToolEnchantTier, number> = {
  rare: 0.12,
  epic: 0.22,
  mythic: 0.35,
  divine: 0.48,
};

export const ENCHANT_MIDAS_TOUCH_MONEY_PCT: Record<ToolEnchantTier, number> = {
  rare: 10,
  epic: 18,
  mythic: 28,
  divine: 40,
};

export const ENCHANT_MIDAS_TOUCH_DROP_CHANCE: Record<ToolEnchantTier, number> = {
  rare: 0.1,
  epic: 0.16,
  mythic: 0.24,
  divine: 0.35,
};

export const ENCHANT_TREASURE_BONUS: Record<ToolEnchantTier, number> = {
  rare: 0.08,
  epic: 0.14,
  mythic: 0.22,
  divine: 0.3,
};

export const ENCHANT_ABUNDANT_EXTRA: Record<ToolEnchantTier, number> = {
  rare: 1,
  epic: 2,
  mythic: 3,
  divine: 4,
};

export const ENCHANT_ABUNDANT_MONEY_PCT: Record<ToolEnchantTier, number> = {
  rare: 10,
  epic: 18,
  mythic: 28,
  divine: 38,
};

export const ENCHANT_ALCHEMIST_TIDE_DROP_CHANCE: Record<ToolEnchantTier, number> = {
  rare: 0.12,
  epic: 0.2,
  mythic: 0.3,
  divine: 0.42,
};

export const ENCHANT_ALCHEMIST_TIDE_MONEY_PCT: Record<ToolEnchantTier, number> = {
  rare: 10,
  epic: 16,
  mythic: 24,
  divine: 32,
};
