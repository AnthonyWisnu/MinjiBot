import { PlayerAnalytics } from "./politics/playerAnalytics";

export {
  BUDGET_COOLDOWN_MS,
  CLAN_BUFF_COOLDOWN_MS,
  CLAN_WAR_COOLDOWN_MS,
  COUP_GROUP_COOLDOWN_MS,
} from "./cooldownCatalog";
export {
  ELECTION_DURATION_MS,
  ELECTION_MAX_CANDIDATES,
  CANDIDATE_MIN_LEVEL,
  CANDIDATE_REGISTRATION_FEE,
  VOTE_PARTICIPATION_XP,
  PRESIDENCY_TERM_MS,
  PRESIDENCY_INAUGURATION_XP,
  BUDGET_MIN_AMOUNT,
  BUDGET_DEFAULT_AMOUNT,
  BUDGET_MAX_AMOUNT,
  BUDGET_MAX_PER_RECIPIENT,
  BUDGET_MAX_RECIPIENTS,
  DANARAKYAT_MIN_AMOUNT,
  DANARAKYAT_DEFAULT_AMOUNT,
  DANARAKYAT_MAX_AMOUNT,
  DANARAKYAT_MAX_PER_RECIPIENT,
  COUP_MIN_LEVEL,
  COUP_COST,
  COUP_SUCCESS_RATE,
  COUP_FAIL_JAIL_MS,
  COUP_SUCCESS_XP,
  CLAN_MAX_LEVEL,
  CLAN_UPGRADE_BASE_COST,
  CLAN_POWER_BONUS_PER_LEVEL_PERCENT,
  CLAN_WAR_LOOT_PERCENT,
  CLAN_WAR_MAX_LOOT,
  CLAN_WAR_WIN_BONUS_MONEY,
  CLAN_WAR_WIN_BONUS_XP,
  HISTORY_DEFAULT_LIMIT,
  HISTORY_MAX_LIMIT,
} from "./politics/politics.constants";
export type {
  ElectionCandidate,
  GroupElectionSession,
  GroupPresidency,
  ElectionCandidateSummary,
  ElectionInspectResult,
  ElectionFinalizeResult,
  RegisterCandidateResult,
  CastVoteResult,
  PresidentStatusSnapshot,
  DistributeBudgetResult,
  CoupResult,
  ClanUpgradeResult,
  ClanBuffResult,
  ClanWarResult,
} from "./politics/politics.types";
export type {
  PlayerCompareMetrics,
  ComparePlayersResult,
  TargetRankMilestone,
  TargetRankResult,
  TransactionHistoryItem,
  TransactionHistoryResult,
  PlayerStatisticsResult,
  HallOfFameSnapshot,
} from "./politics/playerAnalytics.types";
export {
  slugifyClanTarget,
  getClanUpgradeCost,
  getClanBuffDurationMinutes,
  getClanBuffXp,
  getTransactionTypeLabel,
} from "./politics/politics.rules";

export class PoliticsClanAnalyticsService extends PlayerAnalytics {}

export const politicsClanAnalyticsService = new PoliticsClanAnalyticsService();
