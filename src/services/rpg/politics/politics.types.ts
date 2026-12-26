export interface ElectionCandidate {
  userJid: string;
  slogan: string;
  registeredAt: number;
}

export interface GroupElectionSession {
  groupJid: string;
  startedByJid: string;
  startedAt: number;
  endsAt: number;
  candidates: ElectionCandidate[];
  votes: Map<string, string>; // voterJid -> candidateJid
}

export interface GroupPresidency {
  groupJid: string;
  presidentJid: string;
  slogan: string;
  electedAt: number;
  termEndsAt: number;
  totalDistributed: bigint;
  lastBudgetAt: number;
  lastPeopleSubsidyDay?: string;
  coupsRepelled: number;
  viaCoup: boolean;
}

export interface ElectionCandidateSummary {
  index: number;
  userJid: string;
  slogan: string;
  votes: number;
  percent: number;
}

export interface ElectionInspectResult {
  mode: "started" | "active" | "auto_finalized" | "president_serving";
  remainingMs: number;
  totalVotes: number;
  candidates: ElectionCandidateSummary[];
  president: GroupPresidency | null;
  winnerJid: string | null;
  winnerVotes: number;
  winnerXpBonus: number;
}

export interface ElectionFinalizeResult {
  winnerJid: string | null;
  winnerSlogan: string;
  winnerVotes: number;
  totalVotes: number;
  termEndsAt: number;
  xpAwarded: number;
  ranking: ElectionCandidateSummary[];
}

export interface RegisterCandidateResult {
  candidateJid: string;
  slogan: string;
  feePaid: bigint;
  candidateNumber: number;
  totalCandidates: number;
  currentMoney: bigint;
  treasuryBalance: bigint;
}

export interface CastVoteResult {
  voterJid: string;
  candidateJid: string;
  candidateVotes: number;
  totalVotes: number;
  xpGained: number;
}

export interface PresidentStatusSnapshot {
  president: GroupPresidency | null;
  termRemainingMs: number;
  budgetCooldownMs: number;
  coupCooldownMs: number;
  treasuryBalance: bigint;
  hasActiveElection: boolean;
  electionRemainingMs: number;
}

export interface DistributeBudgetResult {
  presidentJid: string;
  requestedAmount: bigint;
  distributedTotal: bigint;
  perMember: bigint;
  recipients: string[];
  remainingTreasury: bigint;
  totalPresidentDistributed: bigint;
}

export interface CoupResult {
  success: boolean;
  challengerJid: string;
  formerPresidentJid: string;
  costPaid: bigint;
  currentMoney: bigint;
  treasuryBalance: bigint;
  jailMinutes: number;
  xpGained: number;
  termEndsAt: number;
  coupsRepelled: number;
}

export interface ClanUpgradeResult {
  clanName: string;
  oldLevel: number;
  newLevel: number;
  costPaid: bigint;
  remainingTreasury: bigint;
  warPowerBonusPercent: number;
  buffDurationMinutes: number;
}

export interface ClanBuffResult {
  clanName: string;
  clanLevel: number;
  hpAfter: number;
  xpGained: number;
  buffMinutesAdded: number;
  jamuRemainingMs: number;
}

export interface ClanWarResult {
  attackerClanName: string;
  defenderClanName: string;
  attackerLevel: number;
  defenderLevel: number;
  attackerMemberCount: number;
  defenderMemberCount: number;
  attackerPower: number;
  defenderPower: number;
  attackerWon: boolean;
  winnerClanName: string;
  loserClanName: string;
  winnerWarWins: number;
  treasuryLoot: bigint;
  warTax?: bigint;
  winnerTreasuryAfter: bigint;
  loserTreasuryAfter: bigint;
  memberBonusMoney: bigint;
  memberBonusXp: number;
  rewardedMemberJids: string[];
  attackerMvpJid: string | null;
  defenderMvpJid: string | null;
}
