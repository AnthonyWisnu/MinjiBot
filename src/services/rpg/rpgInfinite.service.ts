import { SoloBossCombat } from "./infinite/soloBossCombat";

export { DIVINE_ENCHANT_MIN_TOOL_LEVEL, ENCHANT_MIN_TOOL_LEVEL } from "./rpgCatalog";
export { GLOBAL_BOSS_RECOVERY_MS, INFINITE_RPG_COOLDOWNS_MS } from "./cooldownCatalog";
export { MAX_PET_LEVEL } from "./rpgState";
export { MAX_PET_STAGE } from "./rpgCatalog";
export { MAX_TOOL_LEVEL } from "./rpgCatalog";
export {
  MAX_DAILY_SHOP_BATUTEMPA_BUY,
  MAX_DAILY_SHOP_BERLIAN_BUY,
  MAX_DAILY_SHOP_CRATE_BUY,
  MAX_PET_CARE_BATCH,
  getBossCooldownKey,
} from "./infinite/infinite.constants";
export type { InventorySnapshot, PetPenSnapshot, PetEvolutionOverviewEntry, PetEvolutionOverviewResult, PetEvolutionResult, PetAdoptResult, PetEggHatchResult, PetExpeditionStatus, PetExpeditionStartResult, PetExpeditionClaimResult } from "./infinite/petAndInventory.types";
export type { HealResult, AdventureResult, GatherResult, CookResult, AlchemyCraftResult, AlchemyUseResult, ShopTradeResult, ShopBuyBatchRequest, ShopBuyBatchResult, ShopSellAllScope, ShopSellAllResult, ToolForgeResult, ToolCraftBatchResult, ToolUpgradeBatchResult } from "./infinite/adventureAndShop.types";
export type { EnchantOverviewEntry, EnchantOverviewResult, EnchantToolResult, OpenCrateResult, PetCareResult, ToolRepairEntry, ToolRepairResult, BossFightResult, SoloBossOverviewEntry, SoloBossOverviewResult } from "./infinite/combatAndGear.types";
export { calculatePlayerCombatPower, calculateToolRepairQuote } from "./infinite/combatRules";

export class RpgInfiniteService extends SoloBossCombat {}

export const rpgInfiniteService = new RpgInfiniteService();
