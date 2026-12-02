import type { KeyedMutex } from "../../../utils/keyedMutex";
import type { RandomProvider } from "../../member/randomProvider";
import type { WarDb, WarProfileStore, WarTxStore } from "../teamWarSettlement";

export type WarTeam = "a" | "b";
export type WarPhase = "lobby" | "active";

export interface WarFighter {
  userJid: string;
  team: WarTeam;
  hp: number;
  swordLevel: number;
  armorLevel: number;
  lastAttackAt: number;
}

export interface TeamWarSession {
  groupJid: string;
  hostJid: string;
  betPerPlayer: bigint;
  phase: WarPhase;
  fighters: WarFighter[];
  createdAt: number;
  expiresAt: number;
}

export interface WarAttackOutcome {
  attackerJid: string;
  targetJid: string;
  damage: number;
  targetHpAfter: number;
  targetEliminated: boolean;
  winningTeam: WarTeam | null;
  rewardPerWinner: bigint;
  winnerXpGained?: number;
  winnerJids: string[];
  loserJids: string[];
  session: TeamWarSession;
}

export interface TeamWarDeps {
  profileRepo: WarProfileStore;
  txRepo: WarTxStore;
  random: RandomProvider;
  db: WarDb;
}

export interface TeamWarStore {
  sessions: Map<string, TeamWarSession>;
  lastWarEndedAt: Map<string, number>;
  pendingRefunds: Set<Promise<void>>;
  mutex: KeyedMutex;
}

export const WAR_MIN_BET = 250_000n;
export const WAR_MAX_BET = 15_000_000n;
export const WAR_DEFAULT_BET = 500_000n;
export const WAR_VICTORY_BONUS_PER_WINNER = 50_000n;
export const WAR_WIN_XP = 180;
export const WAR_LOSE_XP = 40;
export const WAR_TTL_MS = 15 * 60 * 1000;
export const WAR_ATTACK_COOLDOWN_MS = 5_000;
export const WAR_MAX_PER_TEAM = 5;
export const MAX_WAR_ROOMS = 50;
export const MAX_WAR_COOLDOWNS = 500;
