import { GroupMemberProfileRepository } from "../../repositories/groupMemberProfile.repository";
import { GroupMemberTransactionRepository } from "../../repositories/groupMemberTransaction.repository";
import { prisma } from "../../repositories/prismaClient";
import { KeyedMutex } from "../../utils/keyedMutex";
import { defaultRandom, type RandomProvider } from "../member/randomProvider";
import { executeWarAttack } from "./teamWar/teamWarCombat.helper";
import {
  cancelWarSession,
  createWarLobby,
  joinWarTeam,
  startWarSession,
} from "./teamWar/teamWarLobby.helper";
import {
  WAR_DEFAULT_BET,
  type TeamWarDeps,
  type TeamWarSession,
  type TeamWarStore,
  type WarAttackOutcome,
  type WarTeam,
} from "./teamWar/teamWar.models";
import { flushWarRefunds, sweepExpiredWars } from "./teamWar/teamWarState.helper";
import type { WarDb, WarProfileStore, WarTxStore } from "./teamWarSettlement";

export {
  WAR_DEFAULT_BET,
  WAR_LOSE_XP,
  WAR_MAX_BET,
  WAR_MIN_BET,
  WAR_TTL_MS,
  WAR_VICTORY_BONUS_PER_WINNER,
  WAR_WIN_XP,
} from "./teamWar/teamWar.models";

export type {
  TeamWarSession,
  WarAttackOutcome,
  WarFighter,
  WarPhase,
  WarTeam,
} from "./teamWar/teamWar.models";

export class TeamWarService {
  private readonly store: TeamWarStore = {
    sessions: new Map<string, TeamWarSession>(),
    lastWarEndedAt: new Map<string, number>(),
    pendingRefunds: new Set<Promise<void>>(),
    mutex: new KeyedMutex(),
  };
  private readonly deps: TeamWarDeps;

  constructor(
    profileRepo: WarProfileStore = new GroupMemberProfileRepository(),
    txRepo: WarTxStore = new GroupMemberTransactionRepository(),
    random: RandomProvider = defaultRandom,
    db: WarDb = prisma,
  ) {
    this.deps = { profileRepo, txRepo, random, db };
  }

  async flushPendingRefunds(): Promise<void> {
    await flushWarRefunds(this.store);
  }

  clearCacheForSeasonReset(): void {
    this.store.sessions.clear();
    this.store.lastWarEndedAt.clear();
    this.store.pendingRefunds.clear();
  }

  getSession(groupJid: string, nowMs = Date.now()): TeamWarSession | null {
    sweepExpiredWars(this.store, this.deps, nowMs);
    return this.store.sessions.get(groupJid) ?? null;
  }

  async createLobby(
    groupJid: string,
    hostJid: string,
    betPerPlayer: bigint = WAR_DEFAULT_BET,
    nowMs = Date.now(),
  ): Promise<TeamWarSession> {
    return createWarLobby(this.store, this.deps, groupJid, hostJid, betPerPlayer, nowMs);
  }

  async joinTeam(
    groupJid: string,
    userJid: string,
    team: WarTeam,
    nowMs = Date.now(),
  ): Promise<TeamWarSession> {
    return joinWarTeam(this.store, this.deps, groupJid, userJid, team, nowMs);
  }

  startWar(groupJid: string, actorJid: string, nowMs = Date.now()): TeamWarSession {
    return startWarSession(this.store, this.deps, groupJid, actorJid, nowMs);
  }

  cancelWar(groupJid: string, actorJid: string, isAdminOrOwner: boolean, nowMs = Date.now()): void {
    cancelWarSession(this.store, this.deps, groupJid, actorJid, isAdminOrOwner, nowMs);
  }

  async attackEnemy(
    groupJid: string,
    attackerJid: string,
    targetJid: string,
    nowMs = Date.now(),
  ): Promise<WarAttackOutcome> {
    return executeWarAttack(this.store, this.deps, groupJid, attackerJid, targetJid, nowMs);
  }
}

export const teamWarService = new TeamWarService();
