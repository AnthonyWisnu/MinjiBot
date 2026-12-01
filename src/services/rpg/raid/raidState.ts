import { MAX_ACTIVE_GROUPS } from "./raid.constants";
import { AppUserError } from "../../../errors/appUserError";
import { isDeepStrictEqual } from "node:util";
import type { Prisma } from "@prisma/client";
import { lockTenantOperation, lockTenantRow } from "../../../repositories/economyLocks.repository";
import {
  extractGroupEventStateObject,
  readGroupEventSection,
  writeGroupEventSection,
  writeGroupEventSectionInTx,
} from "../../group/groupEventState.store";
import { GroupMemberProfileRepository } from "../../../repositories/groupMemberProfile.repository";
import { GroupMemberTransactionRepository } from "../../../repositories/groupMemberTransaction.repository";
import { prisma } from "../../../repositories/prismaClient";
import { KeyedMutex } from "../../../utils/keyedMutex";
import { defaultRandom, type RandomProvider } from "../../member/randomProvider";
import { WORLD_BOSS_TTL_MS, WORLD_BOSS_HISTORY_LIMIT } from "./raid.constants";
import { WORLD_BOSS_CATALOG } from "./raid.catalog";
import type { ActiveWorldBoss, DefeatedBossRecord, BountyEntry } from "./raid.types";
import type { RaidProfileStore, RaidTxStore, RaidTx, RaidDb } from "./raid.ports";
import { evictOldestIfNeeded } from "./raid.rules";
import {
  parsePersistedWorldBossState,
  serializePersistedWorldBossState,
} from "./worldBoss.persistence";
import {
  parsePersistedBountiesSection,
  serializePersistedBountiesSection,
} from "./bounty.persistence";

class WorldBossStateChangedError extends Error {}

export abstract class RaidState {
  protected readonly activeBossByGroup = new Map<string, ActiveWorldBoss>();

  protected readonly bossHistoryByGroup = new Map<string, DefeatedBossRecord[]>();

  protected readonly bossRespawnAtByGroup = new Map<string, number>();

  private readonly hydratedBossGroups = new Set<string>();
  private readonly bossMutex = new KeyedMutex();

  protected readonly bountiesByGroup = new Map<string, Map<string, BountyEntry>>();

  protected readonly bountyMutex = new KeyedMutex();
  private readonly hydratedBountyGroups = new Set<string>();

  constructor(
    protected readonly profileRepo: RaidProfileStore = new GroupMemberProfileRepository(),
    protected readonly txRepo: RaidTxStore = new GroupMemberTransactionRepository(),
    protected readonly random: RandomProvider = defaultRandom,
    protected readonly db: RaidDb = prisma,
  ) {}

  protected evictBountyGroupsIfNeeded(): void {
    for (const evictedKey of evictOldestIfNeeded(this.bountiesByGroup, MAX_ACTIVE_GROUPS)) {
      this.hydratedBountyGroups.delete(evictedKey);
    }
  }

  protected evictBossGroupsIfNeeded(): void {
    for (const evictedKey of evictOldestIfNeeded(this.activeBossByGroup, MAX_ACTIVE_GROUPS)) {
      this.hydratedBossGroups.delete(evictedKey);
    }
  }

  protected async hydrateGroupBountyState(
    groupJid: string,
    tx?: RaidTx,
    force = false,
  ): Promise<void> {
    if (!force && this.hydratedBountyGroups.has(groupJid)) return;
    this.hydratedBountyGroups.add(groupJid);

    const client = tx?.tenantGroup ?? this.db.tenantGroup;
    let raw: unknown;
    let hasEventField = false;
    if (force && client) {
      const tenant = await client.findUnique({ where: { groupJid } });
      if (tenant) {
        hasEventField = true;
        raw = extractGroupEventStateObject(tenant.groupEventState).bounties;
      }
    } else {
      raw = await readGroupEventSection(client, groupJid, "bounties");
      hasEventField = raw !== undefined;
    }

    if (!hasEventField) return;
    const board = parsePersistedBountiesSection(groupJid, raw);
    if (board.size > 0) {
      this.bountiesByGroup.set(groupJid, board);
      this.evictBountyGroupsIfNeeded();
    } else if (force) {
      this.bountiesByGroup.delete(groupJid);
    }
  }

  protected async persistGroupBountyState(groupJid: string, tx?: RaidTx): Promise<void> {
    const payload = serializePersistedBountiesSection(this.bountiesByGroup.get(groupJid));
    if (tx?.tenantGroup) {
      await writeGroupEventSectionInTx(tx, tx.tenantGroup, groupJid, "bounties", payload);
      return;
    }
    await writeGroupEventSection(this.db.tenantGroup, groupJid, "bounties", payload);
  }

  protected async hydrateGroupBossState(groupJid: string): Promise<void> {
    if (this.hydratedBossGroups.has(groupJid)) return;
    this.hydratedBossGroups.add(groupJid);

    if (!this.db.tenantGroup) return;
    try {
      const tenant = await this.db.tenantGroup.findUnique({ where: { groupJid } });
      if (!tenant?.worldBossState) return;
      const parsed = parsePersistedWorldBossState(groupJid, tenant.worldBossState);
      if (parsed.active) {
        this.activeBossByGroup.set(groupJid, parsed.active);
        this.evictBossGroupsIfNeeded();
      }
      if (parsed.respawnAt > 0) {
        this.bossRespawnAtByGroup.set(groupJid, parsed.respawnAt);
        evictOldestIfNeeded(this.bossRespawnAtByGroup, MAX_ACTIVE_GROUPS);
      }
      if (parsed.history.length > 0) {
        this.bossHistoryByGroup.set(groupJid, parsed.history);
        evictOldestIfNeeded(this.bossHistoryByGroup, MAX_ACTIVE_GROUPS);
      }
    } catch {
      // Abaikan jika gagal membaca state boss dari DB; fallback aman ke state in-memory
    }
  }

  protected async lockBountyStateInTx(tx: RaidTx, groupJid: string): Promise<void> {
    await lockTenantOperation(tx, groupJid, "bounties");
    await lockTenantRow(tx, groupJid);
  }

  protected snapshotBossState(groupJid: string): Prisma.InputJsonValue {
    return serializePersistedWorldBossState(
      this.activeBossByGroup.get(groupJid) ?? null,
      this.bossRespawnAtByGroup.get(groupJid) ?? 0,
      this.bossHistoryByGroup.get(groupJid) ?? [],
    );
  }

  protected async checkBossInTx(
    tx: RaidTx,
    groupJid: string,
    expected: Prisma.InputJsonValue,
  ): Promise<void> {
    if (!(await lockTenantOperation(tx, groupJid, "worldBoss"))) return;
    const tenant = await tx.tenantGroup?.findUnique({ where: { groupJid } });
    if (!tenant) throw new Error("Data grup untuk World Boss tidak tersedia");
    const saved = parsePersistedWorldBossState(groupJid, tenant.worldBossState);
    const current = serializePersistedWorldBossState(saved.active, saved.respawnAt, saved.history);
    if (!isDeepStrictEqual(current, expected)) throw new WorldBossStateChangedError();
  }

  protected async persistBossChange(
    groupJid: string,
    expected: Prisma.InputJsonValue,
  ): Promise<void> {
    await this.db.$transaction(async (tx) => {
      await this.checkBossInTx(tx, groupJid, expected);
      await this.persistGroupBossState(groupJid, tx);
    });
  }

  protected runBossOperation<T>(groupJid: string, work: () => Promise<T>): Promise<T> {
    return this.bossMutex.run(groupJid, async () => {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        await this.hydrateGroupBossState(groupJid);
        const before = this.activeBossByGroup.get(groupJid);
        const active = before ? { ...before, damageByUser: new Map(before.damageByUser) } : null;
        const history = this.bossHistoryByGroup.get(groupJid);
        const respawnAt = this.bossRespawnAtByGroup.get(groupJid);
        try {
          return await work();
        } catch (error) {
          if (this.db.tenantGroup) {
            this.hydratedBossGroups.delete(groupJid);
            this.activeBossByGroup.delete(groupJid);
            this.bossHistoryByGroup.delete(groupJid);
            this.bossRespawnAtByGroup.delete(groupJid);
          } else {
            if (active) this.activeBossByGroup.set(groupJid, active);
            else this.activeBossByGroup.delete(groupJid);
            if (history) this.bossHistoryByGroup.set(groupJid, history);
            else this.bossHistoryByGroup.delete(groupJid);
            if (respawnAt !== undefined) this.bossRespawnAtByGroup.set(groupJid, respawnAt);
            else this.bossRespawnAtByGroup.delete(groupJid);
          }
          if (!(error instanceof WorldBossStateChangedError)) throw error;
        }
      }
      throw new AppUserError("Status World Boss berubah beberapa kali. Silakan coba lagi.");
    });
  }

  protected async persistGroupBossState(groupJid: string, tx?: RaidTx): Promise<void> {
    const tenantClient = tx?.tenantGroup ?? this.db.tenantGroup;
    if (!tenantClient) return;
    const payload = serializePersistedWorldBossState(
      this.activeBossByGroup.get(groupJid) ?? null,
      this.bossRespawnAtByGroup.get(groupJid) ?? 0,
      this.bossHistoryByGroup.get(groupJid) ?? [],
    );
    try {
      await tenantClient.update({
        where: { groupJid },
        data: { worldBossState: payload },
      });
    } catch (error) {
      if (tx && "$queryRaw" in tx && typeof tx.$queryRaw === "function") throw error;
    }
  }

  protected pushBossHistory(groupJid: string, record: DefeatedBossRecord): void {
    const prev = this.bossHistoryByGroup.get(groupJid) ?? [];
    const next = [record, ...prev].slice(0, WORLD_BOSS_HISTORY_LIMIT);
    this.bossHistoryByGroup.set(groupJid, next);
    evictOldestIfNeeded(this.bossHistoryByGroup, MAX_ACTIVE_GROUPS);
  }

  protected createFreshWorldBoss(groupJid: string, nowMs: number): ActiveWorldBoss {
    const idx = this.random.intBetween(0, WORLD_BOSS_CATALOG.length - 1);
    const spec = WORLD_BOSS_CATALOG[idx] ?? WORLD_BOSS_CATALOG[0];
    if (!spec) {
      throw new AppUserError("Katalog World Boss tidak tersedia.");
    }

    const boss: ActiveWorldBoss = {
      groupJid,
      spec,
      currentHp: spec.maxHp,
      spawnedAt: nowMs,
      expiresAt: nowMs + WORLD_BOSS_TTL_MS,
      damageByUser: new Map<string, number>(),
      hitsCount: 0,
    };
    this.activeBossByGroup.set(groupJid, boss);
    this.evictBossGroupsIfNeeded();
    return boss;
  }

  clearCacheForSeasonReset(): void {
    this.activeBossByGroup.clear();
    this.bossHistoryByGroup.clear();
    this.bossRespawnAtByGroup.clear();
    this.hydratedBossGroups.clear();
    this.bountiesByGroup.clear();
    this.hydratedBountyGroups.clear();
  }
}
