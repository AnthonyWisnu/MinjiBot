import type { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import type { MemberRank } from "../../member/rank.service";
import type { TopPrestigeEntry } from "../careerPrestige.service";
import type { GroupPresidency } from "./politics.types";

export interface PlayerCompareMetrics {
  userJid: string;
  level: number;
  rank: MemberRank;
  experience: number;
  totalCash: bigint;
  wallet: bigint;
  bank: bigint;
  combatPower: number;
  prestige: number;
  careerTitle: string;
  startupLabel: string;
  gamesWon: number;
  gamesPlayed: number;
  winRatePercent: number;
  longestStreak: number;
  totalDonated: bigint;
  propertyCount: number;
  uniqueCardCount: number;
  clanName: string | null;
}

export interface ComparePlayersResult {
  left: PlayerCompareMetrics;
  right: PlayerCompareMetrics;
  leftWins: number;
  rightWins: number;
  ties: number;
  overallWinnerJid: string | null;
}

export interface TargetRankMilestone {
  label: string;
  requiredLevel: number;
  levelsAway: number;
}

export interface TargetRankResult {
  userJid: string;
  currentLevel: number;
  reachableLevel: number;
  experience: number;
  currentLevelXp: number;
  nextLevelXp: number;
  xpToNextLevel: number;
  levelProgressPercent: number;
  currentRank: MemberRank;
  nextRank: MemberRank | null;
  xpToNextRank: number;
  rankProgressPercent: number;
  estimatedKuisRuns: number;
  estimatedKerjaRuns: number;
  estimatedBossRuns: number;
  upcomingMilestones: TargetRankMilestone[];
}

export interface TransactionHistoryItem {
  id: string;
  createdAt: Date;
  asset: MemberTransactionAsset;
  type: MemberTransactionType;
  label: string;
  amount: bigint;
  note: string | null;
}

export interface TransactionHistoryResult {
  userJid: string;
  limit: number;
  entries: TransactionHistoryItem[];
}

export interface PlayerStatisticsResult {
  userJid: string;
  customTitle: string | null;
  level: number;
  rank: MemberRank;
  experience: number;
  prestige: number;
  combatPower: number;
  hp: number;
  unspentSkillPoints: number;
  totalSkillPoints: number;
  wallet: bigint;
  bank: bigint;
  totalCash: bigint;
  totalMoneyEarned: bigint;
  totalDonated: bigint;
  pointsBalance: number;
  limitBalance: number;
  gamesPlayed: number;
  gamesWon: number;
  winRatePercent: number;
  currentStreak: number;
  longestStreak: number;
  messageCount: number;
  propertyUnits: number;
  uniqueCards: number;
  achievementsCount: number;
  careerLabel: string;
  startupLabel: string;
  clanLabel: string;
  wealthRank: number;
  xpRank: number;
  levelRank: number;
}

export interface HallOfFameSnapshot {
  president: GroupPresidency | null;
  richest: { userJid: string; totalCash: bigint } | null;
  topXp: { userJid: string; experience: number; rank: MemberRank } | null;
  topLevel: { userJid: string; level: number } | null;
  topPrestige: TopPrestigeEntry | null;
  topGamesWon: { userJid: string; gamesWon: number } | null;
  topDonated: { userJid: string; totalDonated: bigint } | null;
  topStreak: { userJid: string; longestStreak: number } | null;
  topClan: {
    name: string;
    level: number;
    warWins: number;
    treasuryBalance: bigint;
    memberCount: number;
  } | null;
}
