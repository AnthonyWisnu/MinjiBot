import { AppUserError } from "../../../errors/appUserError";
import { formatRemainingDuration } from "../../../utils/currency";
import { WORLD_BOSS_TTL_MS } from "./raid.constants";
import type {
  ActiveWorldBoss,
  DefeatedBossRecord,
  AllTimeBossDamageEntry,
  TopBossDamageResult,
  WorldBossInspectResult,
} from "./raid.types";
import { buildDamageRankings } from "./raid.rules";
import { RaidExpiry } from "./raidExpiry";

export abstract class WorldBossOverview extends RaidExpiry {
  // ======================== 1. WORLD BOSS RAID ========================

  async inspectOrSpawnWorldBoss(
    groupJid: string,
    nowMs: number = Date.now(),
  ): Promise<WorldBossInspectResult> {
    return this.runBossOperation(groupJid, async () => {
      await this.sweepAndPersistBoss(groupJid, nowMs);

      const existing = this.activeBossByGroup.get(groupJid);
      if (existing && existing.currentHp > 0 && existing.expiresAt > nowMs) {
        return {
          spawned: false,
          boss: existing,
          topDamagers: buildDamageRankings(existing.damageByUser),
          remainingMs: existing.expiresAt - nowMs,
        };
      }

      const respawnAt = this.bossRespawnAtByGroup.get(groupJid) ?? 0;
      if (respawnAt > nowMs) {
        throw new AppUserError(
          `World Boss baru saja dikalahkan! Boss berikutnya muncul dalam *${formatRemainingDuration(respawnAt - nowMs)}*.`,
        );
      }

      const before = this.snapshotBossState(groupJid);
      const boss = this.createFreshWorldBoss(groupJid, nowMs);
      await this.persistBossChange(groupJid, before);

      return {
        spawned: true,
        boss,
        topDamagers: [],
        remainingMs: WORLD_BOSS_TTL_MS,
      };
    });
  }

  async getWorldBossStatus(
    groupJid: string,
    nowMs: number = Date.now(),
  ): Promise<{
    active: ActiveWorldBoss | null;
    topDamagers: { userJid: string; damage: number; sharePercent: number }[];
    remainingMs: number;
    respawnRemainingMs: number;
    lastDefeated: DefeatedBossRecord | null;
    history: DefeatedBossRecord[];
  }> {
    return this.runBossOperation(groupJid, async () => {
      await this.sweepAndPersistBoss(groupJid, nowMs);

      const active = this.activeBossByGroup.get(groupJid) ?? null;
      const respawnAt = this.bossRespawnAtByGroup.get(groupJid) ?? 0;
      const history = this.bossHistoryByGroup.get(groupJid) ?? [];
      return {
        active,
        topDamagers: active ? buildDamageRankings(active.damageByUser) : [],
        remainingMs: active ? Math.max(0, active.expiresAt - nowMs) : 0,
        respawnRemainingMs: Math.max(0, respawnAt - nowMs),
        lastDefeated: history[0] ?? null,
        history,
      };
    });
  }

  async getAllTimeTopBossDamage(groupJid: string, limit = 10): Promise<AllTimeBossDamageEntry[]> {
    if (!this.profileRepo.listTopByBossDamage) {
      return [];
    }
    const rows = await this.profileRepo.listTopByBossDamage(groupJid, limit);
    return rows.map((row) => ({
      userJid: row.profile.userJid,
      totalDamage: row.totalDamage,
      bossKills: row.bossKills,
      bossMvpCount: row.bossMvpCount,
    }));
  }

  async getWorldBossHistory(
    groupJid: string,
    nowMs: number = Date.now(),
  ): Promise<DefeatedBossRecord[]> {
    return this.runBossOperation(groupJid, async () => {
      await this.sweepAndPersistBoss(groupJid, nowMs);
      return this.bossHistoryByGroup.get(groupJid) ?? [];
    });
  }

  async getTopBossDamage(
    groupJid: string,
    nowMs: number = Date.now(),
  ): Promise<TopBossDamageResult | null> {
    return this.runBossOperation(groupJid, async () => {
      await this.sweepAndPersistBoss(groupJid, nowMs);

      const active = this.activeBossByGroup.get(groupJid);
      const history = this.bossHistoryByGroup.get(groupJid) ?? [];
      const allTimeTop = await this.getAllTimeTopBossDamage(groupJid, 5);

      if (active && active.damageByUser.size > 0) {
        return {
          source: "active",
          isActive: true,
          bossName: active.spec.name,
          currentHp: active.currentHp,
          maxHp: active.spec.maxHp,
          activeBossPendingName: null,
          rankings: buildDamageRankings(active.damageByUser),
          allTimeTop,
        };
      }

      const last = history[0];
      if (last && last.rankings.length > 0) {
        return {
          source: "last",
          isActive: false,
          bossName: last.bossName,
          outcome: last.outcome,
          currentHp: last.remainingHp ?? 0,
          maxHp: last.maxHp,
          activeBossPendingName: active ? active.spec.name : null,
          rankings: last.rankings,
          allTimeTop,
        };
      }

      if (allTimeTop.length > 0) {
        return {
          source: "alltime",
          isActive: Boolean(active),
          bossName: active ? active.spec.name : "All-Time Raid",
          currentHp: active ? active.currentHp : 0,
          maxHp: active ? active.spec.maxHp : 0,
          activeBossPendingName: active ? active.spec.name : null,
          rankings: [],
          allTimeTop,
        };
      }

      return null;
    });
  }
}
