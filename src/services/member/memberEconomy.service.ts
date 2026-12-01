import { GameRewardsEconomy } from "./economy/gameRewardsEconomy";

export { MAX_SAFE_ECONOMY_INT, generateCorrelationId } from "./economy/economyRules";

export class MemberEconomyService extends GameRewardsEconomy {}

export const memberEconomyService = new MemberEconomyService();
