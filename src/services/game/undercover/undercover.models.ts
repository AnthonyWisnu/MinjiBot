import { EXTRA_UNDERCOVER_WORD_PAIRS } from "./undercoverWords.catalog";

export type UndercoverRole = "warga" | "undercover";

export type UndercoverPhase = "lobby" | "voting";

export interface UndercoverPlayer {
  slot: number;
  userJid: string;
  role: UndercoverRole;
  word: string;
  alive: boolean;
}

export interface UndercoverSession {
  groupJid: string;
  hostJid: string;
  phase: UndercoverPhase;
  roundNumber: number;
  citizenWord: string;
  undercoverWord: string;
  players: UndercoverPlayer[];
  votes: Map<number, number>;
  createdAt: number;
  expiresAt: number;
}

export interface UndercoverWinnerSummary {
  winningTeam: UndercoverRole;
  winners: UndercoverPlayer[];
  rewardMoneyBase: bigint;
  rewardXp: number;
  rewardPoints: number;
}

export interface UndercoverVoteResolution {
  eliminatedPlayer: UndercoverPlayer | null;
  wasTie: boolean;
  winner: UndercoverWinnerSummary | null;
  session: UndercoverSession;
}

export const UNDERCOVER_MIN_PLAYERS = 4;

export const UNDERCOVER_MAX_PLAYERS = 10;

export const UNDERCOVER_TTL_MS = 15 * 60 * 1000;

export const UNDERCOVER_WARGA_REWARD = 35_000n;

export const UNDERCOVER_SPY_REWARD = 50_000n;

export const MAX_UNDERCOVER_ROOMS = 50;

export const WORD_PAIRS: readonly [string, string][] = [
  ["Kopi", "Teh"],
  ["Indomie", "Mie Sedaap"],
  ["Gojek", "Grab"],
  ["Kucing", "Harimau"],
  ["Bakso", "Cilok"],
  ["Android", "iPhone"],
  ["Nasi Goreng", "Mie Goreng"],
  ["Pantai", "Kolam Renang"],
  ["Sepeda", "Motor"],
  ["Bantal", "Guling"],
  ["WhatsApp", "Telegram"],
  ["YouTube", "TikTok"],
  ["Sate", "Rendang"],
  ["Hujan", "Gerimis"],
  ["Matahari", "Bulan"],
  ["Kemeja", "Kaos"],
  ["Sepatu", "Sandal"],
  ["Dokter", "Perawat"],
  ["Sekolah", "Kampus"],
  ["Bioskop", "Teater"],
  ["Pizza", "Burger"],
  ["Es Krim", "Yogurt"],
  ["Gitar", "Ukulele"],
  ["Anjing", "Serigala"],
  ["Buku", "Majalah"],
  ["Pensil", "Pulpen"],
  ["Bola Basket", "Bola Voli"],
  ["Kereta Api", "Bus"],
  ["Laptop", "Tablet"],
  ["Cokelat", "Keju"],
  ...EXTRA_UNDERCOVER_WORD_PAIRS,
];

import type { GameWinInput, GameWinSettlement } from "../../member/economy/gameRewardsEconomy";

export interface UndercoverEconomy {
  awardGameWinBundle?(input: GameWinInput): Promise<GameWinSettlement>;
  creditMoney(input: {
    groupJid: string;
    userJid: string;
    amount: bigint;
    type: "GAME_REWARD";
    scaleByLevel?: boolean;
    correlationId?: string;
    note?: string;
  }): Promise<unknown>;
  creditPoints(input: {
    groupJid: string;
    userJid: string;
    amount: number;
    type: "GAME_REWARD";
    correlationId?: string;
    note?: string;
  }): Promise<unknown>;
  creditXp(input: {
    groupJid: string;
    userJid: string;
    amount: number;
    type: "GAME_REWARD";
    correlationId?: string;
    note?: string;
  }): Promise<unknown>;
}

export function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    const swp = arr[j];
    if (tmp !== undefined && swp !== undefined) {
      arr[i] = swp;
      arr[j] = tmp;
    }
  }
  return arr;
}
