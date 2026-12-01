import type { AlchemyItemId } from "../rpgCatalog";
import type { CrateType, ToolType } from "../rpgState";

export interface HealResult {
  potionsUsed: number;
  hpBefore: number;
  hpAfter: number;
  potionsLeft: number;
}

export interface AdventureResult {
  zone: string;
  moneyGained: bigint;
  xpGained: number;
  hpLost: number;
  hpAfter: number;
  itemsFound: Record<string, number>;
  crateFound: CrateType | null;
  currentMoney: bigint;
  vampiricHealed?: number;
  enchantNote?: string | null;
}

export interface GatherResult {
  action: "nebang" | "berkebon";
  moneyGained: bigint;
  xpGained: number;
  itemsGained: Record<string, number>;
  toolBonusPercent: number;
  toolLabel?: string;
  toolLevel?: number;
  currentMoney: bigint;
  enchantNote?: string | null;
}

export interface CookResult {
  recipeId: string;
  recipeLabel: string;
  quantity: number;
  xpGained: number;
  totalOwned: number;
  sellValueEach: bigint;
}

export interface EatFoodResult {
  foodId: string;
  foodLabel: string;
  hpBefore: number;
  hpAfter: number;
  hpHealed: number;
  atkPct: number;
  defPct: number;
  xpPct: number;
  buffDurationMin: number;
  remainingOwned: number;
}

export interface AlchemyCraftResult {
  recipeId: AlchemyItemId;
  recipeLabel: string;
  quantity: number;
  xpGained: number;
  totalOwned: number;
  effectDesc: string;
  ingredientsUsed: Record<string, number>;
}

export interface AlchemyUseResult {
  itemId: AlchemyItemId;
  itemLabel: string;
  quantityUsed: number;
  remainingOwned: number;
  summaryText: string;
  hpAfter?: number;
  clearedUgd?: boolean;
  petLabel?: string;
  petOldLevel?: number;
  petNewLevel?: number;
  petExpGained?: number;
  resetActionLabel?: string;
}

export interface ShopTradeResult {
  mode: "buy" | "sell";
  itemId: string;
  itemLabel: string;
  quantity: number;
  totalMoney: bigint;
  currentMoney: bigint;
  remainingQty: number;
}

export interface ShopBuyBatchRequest {
  itemId: string;
  quantity: number;
}

export interface ShopBuyBatchResult {
  items: {
    itemId: string;
    itemLabel: string;
    quantity: number;
    subtotalMoney: bigint;
    remainingQty: number;
  }[];
  totalMoney: bigint;
  currentMoney: bigint;
}

export type ShopSellAllScope = "food" | "material" | "all";

export interface ShopSellAllResult {
  scope: ShopSellAllScope;
  itemsSold: {
    itemId: string;
    itemLabel: string;
    quantity: number;
    subtotalMoney: bigint;
  }[];
  totalQuantity: number;
  totalMoney: bigint;
  currentMoney: bigint;
}

export interface ToolForgeResult {
  mode: "craft" | "upgrade";
  toolId: ToolType;
  toolLabel: string;
  newLevel: number;
  durability: number;
  moneySpent: bigint;
  currentMoney: bigint;
}

export interface ToolCraftBatchResult {
  crafted: {
    toolId: ToolType;
    toolLabel: string;
    newLevel: number;
    moneySpent: bigint;
  }[];
  totalMoneySpent: bigint;
  materialsUsed: Record<string, number>;
  xpGained: number;
  currentMoney: bigint;
}

export interface ToolUpgradeBatchResult {
  toolId: ToolType;
  toolLabel: string;
  oldLevel: number;
  newLevel: number;
  levelsGained: number;
  durability: number;
  totalMoneySpent: bigint;
  materialsUsed: Record<string, number>;
  xpGained: number;
  stoppedReason: "reached_target" | "max_level" | "insufficient_resources";
  currentMoney: bigint;
}
