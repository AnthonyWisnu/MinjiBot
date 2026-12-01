import { isDeepStrictEqual } from "node:util";
import {
  extractGroupEventStateObject,
  readGroupEventSection,
  writeGroupEventSection,
  writeGroupEventSectionInTx,
} from "../../group/groupEventState.store";
import { lockTenantOperation } from "../../../repositories/economyLocks.repository";
import { GroupMemberProfileRepository } from "../../../repositories/groupMemberProfile.repository";
import { GroupMemberTransactionRepository } from "../../../repositories/groupMemberTransaction.repository";
import { prisma } from "../../../repositories/prismaClient";
import { KeyedMutex } from "../../../utils/keyedMutex";
import { GroupStateCache } from "../../group/groupStateCache";
import { defaultRandom, type RandomProvider } from "../../member/randomProvider";
import { MAX_ACTIVE_GROUPS } from "./arena.constants";
import type {
  ActiveDanaKaget,
  ActivePoinKaget,
  GroupLotteryState,
  PendingPointDuel,
  PendingPetArenaChallenge,
  PetArenaResult,
} from "./arena.types";
import type { ArenaProfileStore, ArenaTxStore, ArenaDb, ArenaTx } from "./arena.ports";
import { parsePersistedDropsSection, serializePersistedDropsSection } from "./giveaway.persistence";

class DropsStateChangedError extends Error {}

export abstract class ArenaState {
  protected readonly danaDrops = new Map<string, ActiveDanaKaget>();

  protected readonly poinDrops = new Map<string, ActivePoinKaget>();

  protected readonly dropMutex = new KeyedMutex();
  private readonly dropsCache = new GroupStateCache(
    MAX_ACTIVE_GROUPS,
    (groupJid) => {
      this.danaDrops.delete(groupJid);
      this.poinDrops.delete(groupJid);
    },
    (groupJid) => this.dropMutex.has(groupJid),
  );

  protected readonly lotteries = new Map<string, GroupLotteryState>();

  protected readonly lotteryCache = new GroupStateCache(MAX_ACTIVE_GROUPS, (groupJid) => {
    this.lotteries.delete(groupJid);
  });

  protected readonly pendingPointDuels = new Map<string, PendingPointDuel>();

  protected readonly pendingPetChallenges = new Map<string, PendingPetArenaChallenge>();

  constructor(
    protected readonly profileRepo: ArenaProfileStore = new GroupMemberProfileRepository(),
    protected readonly txRepo: ArenaTxStore = new GroupMemberTransactionRepository(),
    protected readonly random: RandomProvider = defaultRandom,
    protected readonly db: ArenaDb = prisma,
  ) {}

  protected async hydrateDropsState(groupJid: string): Promise<void> {
    await this.dropsCache.hydrate(
      groupJid,
      () => readGroupEventSection(this.db.tenantGroup, groupJid, "drops"),
      (raw) => {
        const parsed = parsePersistedDropsSection(groupJid, raw);
        if (parsed.dana) this.danaDrops.set(groupJid, parsed.dana);
        if (parsed.poin) this.poinDrops.set(groupJid, parsed.poin);
      },
    );
  }

  protected writeDropsInTx(
    tx: ArenaTx,
    groupJid: string,
    dana: ActiveDanaKaget | null,
    poin: ActivePoinKaget | null,
  ): Promise<boolean> {
    return writeGroupEventSectionInTx(
      tx,
      tx.tenantGroup,
      groupJid,
      "drops",
      serializePersistedDropsSection(dana, poin),
    );
  }

  protected async checkDropsInTx(tx: ArenaTx, groupJid: string): Promise<void> {
    if (!(await lockTenantOperation(tx, groupJid, "drops"))) return;
    const tenant = await tx.tenantGroup?.findUnique({ where: { groupJid } });
    if (!tenant) throw new Error("Data grup untuk giveaway tidak tersedia");
    const saved = parsePersistedDropsSection(
      groupJid,
      extractGroupEventStateObject(tenant.groupEventState).drops,
    );
    const stored = serializePersistedDropsSection(saved.dana, saved.poin);
    const cached = serializePersistedDropsSection(
      this.danaDrops.get(groupJid) ?? null,
      this.poinDrops.get(groupJid) ?? null,
    );
    if (!isDeepStrictEqual(stored, cached)) {
      this.dropsCache.forget(groupJid);
      throw new DropsStateChangedError("Status giveaway berubah saat diproses");
    }
  }

  protected runDropOperation<T>(groupJid: string, work: () => Promise<T>): Promise<T> {
    return this.dropMutex.run(groupJid, async () => {
      for (let attempt = 0; ; attempt += 1) {
        try {
          return await work();
        } catch (error) {
          if (!(error instanceof DropsStateChangedError) || attempt >= 2) throw error;
        }
      }
    });
  }

  protected async persistDropsState(groupJid: string): Promise<void> {
    const payload = serializePersistedDropsSection(
      this.danaDrops.get(groupJid) ?? null,
      this.poinDrops.get(groupJid) ?? null,
    );
    try {
      await writeGroupEventSection(this.db.tenantGroup, groupJid, "drops", payload, true);
      this.dropsCache.remember(groupJid);
    } catch (error) {
      this.dropsCache.forget(groupJid);
      throw error;
    }
  }

  clearCacheForSeasonReset(): void {
    this.danaDrops.clear();
    this.poinDrops.clear();
    this.dropsCache.clear();
    this.lotteries.clear();
    this.lotteryCache.clear();
    this.pendingPointDuels.clear();
    this.pendingPetChallenges.clear();
  }

  abstract fightPetArena(
    groupJid: string,
    challengerJid: string,
    opponentJid: string,
    bet: bigint,
    nowMs?: number,
  ): Promise<PetArenaResult>;
}
