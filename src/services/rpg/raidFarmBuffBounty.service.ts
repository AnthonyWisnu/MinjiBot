import { BountyHunt } from "./raid/bountyHunt";

export {
  BOUNTY_HUNT_COOLDOWN_MS,
  WORLD_BOSS_ATTACK_COOLDOWN_MS,
  WORLD_BOSS_RESPAWN_COOLDOWN_MS,
} from "./cooldownCatalog";
export {
  WORLD_BOSS_TTL_MS,
  WORLD_BOSS_MIN_HP,
  WORLD_BOSS_MIN_DAMAGE_PER_HIT,
  WORLD_BOSS_MAX_DAMAGE_PER_HIT,
  WORLD_BOSS_MAX_CRIT_DAMAGE_PER_HIT,
  WORLD_BOSS_HISTORY_LIMIT,
  SKILL_RESET_COST,
  FARM_WATER_SPEEDUP_PERCENT,
  COMMODITY_MIN_REFRESH_MS,
  COMMODITY_MAX_REFRESH_MS,
  COMMODITY_EPOCH_MS,
  BUFF_DURATION_MS,
  BUFF_MAX_STACK_MS,
  BOUNTY_MIN_AMOUNT,
  BOUNTY_MAX_AMOUNT,
  BOUNTY_TTL_MS,
  BOUNTY_FAIL_PENALTY,
  BOUNTY_FAIL_MAX_PENALTY,
  BOUNTY_FAIL_PENALTY_PERCENT,
  BOUNTY_EXPIRE_REFUND_PERCENT,
  BOUNTY_UGD_MS,
  BOUNTY_TAX_PERCENT,
} from "./raid/raid.constants";
export {
  WORLD_BOSS_CATALOG,
  SKILL_SPECS,
  FARM_CROP_CATALOG,
  FARM_CROP_MAP,
  BLACK_MARKET_CATALOG,
  BLACK_MARKET_MAP,
} from "./raid/raid.catalog";
export type {
  WorldBossSpec,
  SkillSpec,
  FarmCropSpec,
  BlackMarketBuffSpec,
} from "./raid/raid.catalog";
export type {
  ActiveWorldBoss,
  DefeatedBossRecord,
  AllTimeBossDamageEntry,
  TopBossDamageResult,
  WorldBossInspectResult,
  WorldBossRewardDistribution,
  WorldBossAttackResult,
  SkillOverviewResult,
  SkillUpgradeResult,
  SkillResetResult,
  CommodityQuote,
  FarmOverviewResult,
  PlantCropResult,
  WaterFarmResult,
  HarvestFarmResult,
  SellHarvestResult,
  BlackMarketOverviewResult,
  BatchBuffRequest,
  BuyBuffResult,
  BuyBuffBatchResult,
  UseBuffResult,
  UseBuffBatchResult,
  BountyEntry,
  PostBountyResult,
  HuntBountyResult,
} from "./raid/raid.types";
export { getCommodityMarketQuotesAt } from "./raid/commodityMarket";

export class RaidFarmBuffBountyService extends BountyHunt {}

export const raidFarmBuffBountyService = new RaidFarmBuffBountyService();
