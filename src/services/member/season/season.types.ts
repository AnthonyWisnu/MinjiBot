import type { SeasonArchive, SeasonState } from "@prisma/client";

export const SEASON_CATEGORIES = [
  "NET_WORTH",
  "LEVEL",
  "EXPERIENCE",
  "BOSS_DAMAGE",
  "GAMES_WON",
  "CLAN",
] as const;
export type SeasonCategory = (typeof SEASON_CATEGORIES)[number];
export type SeasonScope = "GLOBAL" | "GROUP";

export interface SeasonBadgeEntry {
  seasonNumber: number;
  seasonName: string;
  scope: SeasonScope;
  category: SeasonCategory;
  rank: number;
  label: string;
  awardedAt: string;
}

export interface SeasonOverview extends SeasonState {
  remainingMs: number | null;
}

export interface GlobalLeaderboardQuery {
  category: SeasonCategory;
  seasonNumber?: number;
  now?: Date;
  botJids?: Iterable<string>;
}

export interface SeasonLeaderboardEntry {
  seasonNumber: number;
  scope: SeasonScope;
  scopeKey: string;
  groupJid: string | null;
  groupName: string | null;
  category: SeasonCategory;
  rank: number;
  subjectId: string;
  displayLabel: string;
  score: bigint;
}

export interface SeasonHistoryEntry {
  archive: SeasonArchive;
  snapshots: SeasonLeaderboardEntry[];
}

export interface SeasonResetResult {
  previousSeasonNumber: number;
  season: SeasonState;
  archived: boolean;
  betaRestart?: boolean;
  profilesReset: number;
  groupsReset: number;
  clansReset: number;
  codesDeleted: number;
  activeGroupJids: string[];
}
