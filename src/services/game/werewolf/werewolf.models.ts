export type WerewolfRole = "werewolf" | "seer" | "guardian" | "warga";

export type WerewolfPhase = "lobby" | "night" | "day";

export interface WerewolfPlayer {
  slot: number;
  userJid: string;
  role: WerewolfRole;
  alive: boolean;
}

export interface WerewolfSession {
  groupJid: string;
  hostJid: string;
  phase: WerewolfPhase;
  dayNumber: number;
  players: WerewolfPlayer[];
  createdAt: number;
  expiresAt: number;
  nightKillTargetSlot: number | null;
  nightGuardTargetSlot: number | null;
  nightActedSlots: Set<number>;
  dayVotes: Map<number, number>; // voterSlot -> targetSlot
}

export interface WerewolfStartResult {
  session: WerewolfSession;
  dmPayloads: { userJid: string; text: string }[];
}

export interface WerewolfNightActionResult {
  groupJid: string;
  actorSlot: number;
  dmReply: string;
  autoResolvedDay: WerewolfNightResolution | null;
}

export interface WerewolfNightResolution {
  groupJid: string;
  dayNumber: number;
  killedPlayer: WerewolfPlayer | null;
  savedByGuardian: boolean;
  winner: WerewolfWinnerSummary | null;
  session: WerewolfSession;
}

export interface WerewolfDayVoteResult {
  voterSlot: number;
  targetSlot: number;
  votedCount: number;
  aliveCount: number;
  autoResolved: WerewolfDayResolution | null;
}

export interface WerewolfDayResolution {
  groupJid: string;
  eliminatedPlayer: WerewolfPlayer | null;
  wasTie: boolean;
  winner: WerewolfWinnerSummary | null;
  nextNightDmPrompts: { userJid: string; text: string }[];
  session: WerewolfSession;
}

export interface WerewolfWinnerSummary {
  winningTeam: "werewolf" | "warga";
  winners: WerewolfPlayer[];
  losers: WerewolfPlayer[];
  rewardMoneyBase: bigint;
  rewardXp: number;
  rewardPoints: number;
}

export const WEREWOLF_MIN_PLAYERS = 4;

export const WEREWOLF_MAX_PLAYERS = 12;

export const WEREWOLF_TTL_MS = 20 * 60 * 1000;

export const MAX_WEREWOLF_ROOMS = 50;

export const WEREWOLF_WIN_MONEY = 50_000n;

export const WEREWOLF_WIN_XP = 250;

export const WEREWOLF_WIN_POINTS = 50;

export const WEREWOLF_LOSE_XP = 50;

import type { GameWinInput, GameWinSettlement } from "../../member/economy/gameRewardsEconomy";

export interface WerewolfEconomy {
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

export const ROLE_LABELS: Record<WerewolfRole, string> = {
  werewolf: "WEREWOLF",
  seer: "SEER (Penerawang)",
  guardian: "GUARDIAN (Pelindung)",
  warga: "WARGA DESA",
};

export const ROLE_INSTRUCTIONS: Record<WerewolfRole, string> = {
  werewolf:
    "Tugasmu: Eliminasi warga setiap malam tanpa ketahuan! Saat malam tiba, kirim DM ke bot: *.ww bunuh <nomor>*",
  seer:
    "Tugasmu: Terawang identitas pemain di malam hari! Saat malam tiba, kirim DM ke bot: *.ww terawang <nomor>*",
  guardian:
    "Tugasmu: Lindungi 1 pemain tiap malam dari serangan Werewolf! Saat malam tiba, kirim DM ke bot: *.ww lindungi <nomor>*",
  warga:
    "Tugasmu: Diskusi di grup saat siang & temukan Werewolf lewat voting (*.ww vote <nomor>)!",
};

export function assignWerewolfRoles(
  playerCount: number,
  shuffleFn: <T>(arr: T[]) => T[] = fisherYatesShuffle,
): WerewolfRole[] {
  const wolfCount = playerCount >= 9 ? 3 : playerCount >= 6 ? 2 : 1;
  const roles: WerewolfRole[] = [];
  for (let i = 0; i < wolfCount; i += 1) {
    roles.push("werewolf");
  }
  roles.push("seer", "guardian");
  while (roles.length < playerCount) {
    roles.push("warga");
  }
  return shuffleFn(roles);
}

export function formatRosterLines(players: readonly WerewolfPlayer[], revealRoles = false): string {
  return players
    .map((p) => {
      const status = p.alive ? "Hidup" : "Gugur";
      const rolePart = revealRoles ? ` [${ROLE_LABELS[p.role]}]` : "";
      return `${String(p.slot)}. @${phoneOf(p.userJid)} (${status})${rolePart}`;
    })
    .join("\n");
}

export function phoneOf(jid: string): string {
  return jid.split("@")[0] ?? jid;
}

export function fisherYatesShuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    const swap = arr[j];
    if (tmp !== undefined && swap !== undefined) {
      arr[i] = swap;
      arr[j] = tmp;
    }
  }
  return arr;
}
