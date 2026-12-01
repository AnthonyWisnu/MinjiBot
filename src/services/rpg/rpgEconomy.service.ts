import { CooldownSummaryService } from "./economy/actions/cooldownSummary";

export { RPG_COOLDOWNS_MS } from "./cooldownCatalog";
export { DEFAULT_GROUP_TREASURY, CASINO_MIN_BET, CASINO_MAX_BET, MIN_TARGET_WALLET_FOR_ACTION, MAX_TAX_PER_ACTION, MAX_ROB_PER_ACTION, MAX_ROB_FINE, BANSOS_POVERTY_THRESHOLD, BANSOS_POVERTY_BONUS, TOP_WEALTH_TAX_MIN_PERCENT, TOP_WEALTH_TAX_MAX_PERCENT, TOP_WEALTH_TAX_MAX_TARGETS } from "./economy/actions/rpgEconomy.constants";
export type { RpgJobType } from "./economy/actions/rpgEconomy.constants";
export type { JobRunResult, CorruptionResult, TaxResult, RobResult, BansosResult, CasinoResult, CooldownCategory, CooldownEntry, CooldownSummary, TopWealthTaxMemberEntry, TopWealthTaxResult } from "./economy/actions/rpgEconomy.types";

export class RpgEconomyService extends CooldownSummaryService {}

export const rpgEconomyService = new RpgEconomyService();
