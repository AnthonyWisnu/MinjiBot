import type { Prisma } from "@prisma/client";
import { WORLD_BOSS_HISTORY_LIMIT } from "./raid.constants";
import { WORLD_BOSS_CATALOG, type WorldBossSpec } from "./raid.catalog";
import type { ActiveWorldBoss, DefeatedBossRecord } from "./raid.types";

export const WORLD_BOSS_SPEC_MAP = new Map<string, WorldBossSpec>(
  WORLD_BOSS_CATALOG.map((spec) => [spec.id, spec]),
);

export function parsePersistedWorldBossState(
  groupJid: string,
  raw: unknown,
): {
  active: ActiveWorldBoss | null;
  respawnAt: number;
  history: DefeatedBossRecord[];
} {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { active: null, respawnAt: 0, history: [] };
  }
  const obj = raw as Record<string, unknown>;

  let active: ActiveWorldBoss | null = null;
  if (obj.active && typeof obj.active === "object" && !Array.isArray(obj.active)) {
    const a = obj.active as Record<string, unknown>;
    const specId = typeof a.specId === "string" ? a.specId : "";
    const spec = WORLD_BOSS_SPEC_MAP.get(specId);
    if (
      spec &&
      typeof a.currentHp === "number" &&
      Number.isFinite(a.currentHp) &&
      typeof a.spawnedAt === "number"
    ) {
      const scaledMaxHp =
        typeof a.maxHp === "number" && Number.isFinite(a.maxHp) && a.maxHp >= 1_000
          ? Math.floor(a.maxHp)
          : spec.maxHp;
      const effectiveSpec = scaledMaxHp !== spec.maxHp ? { ...spec, maxHp: scaledMaxHp } : spec;
      const damageByUser = new Map<string, number>();
      if (a.damageByUser && typeof a.damageByUser === "object" && !Array.isArray(a.damageByUser)) {
        for (const [jid, dmg] of Object.entries(a.damageByUser as Record<string, unknown>)) {
          if (typeof dmg === "number" && Number.isFinite(dmg) && dmg > 0) {
            damageByUser.set(jid, Math.floor(dmg));
          }
        }
      }
      active = {
        groupJid,
        spec: effectiveSpec,
        currentHp: Math.max(0, Math.min(effectiveSpec.maxHp, Math.floor(a.currentHp))),
        spawnedAt: Math.floor(a.spawnedAt),
        expiresAt:
          typeof a.expiresAt === "number" && Number.isFinite(a.expiresAt)
            ? Math.floor(a.expiresAt)
            : 0,
        damageByUser,
        hitsCount:
          typeof a.hitsCount === "number" && Number.isFinite(a.hitsCount) && a.hitsCount >= 0
            ? Math.floor(a.hitsCount)
            : 0,
      };
    }
  }

  const respawnAt =
    typeof obj.respawnAt === "number" && Number.isFinite(obj.respawnAt) && obj.respawnAt > 0
      ? Math.floor(obj.respawnAt)
      : 0;

  const history: DefeatedBossRecord[] = [];
  if (Array.isArray(obj.history)) {
    for (const item of obj.history) {
      if (history.length >= WORLD_BOSS_HISTORY_LIMIT) break;
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const rec = item as Record<string, unknown>;
      if (typeof rec.bossName !== "string" || typeof rec.maxHp !== "number") continue;
      const rankings: { userJid: string; damage: number; sharePercent: number }[] = [];
      if (Array.isArray(rec.rankings)) {
        for (const r of rec.rankings) {
          if (!r || typeof r !== "object" || Array.isArray(r)) continue;
          const rr = r as Record<string, unknown>;
          if (typeof rr.userJid === "string" && typeof rr.damage === "number") {
            rankings.push({
              userJid: rr.userJid,
              damage: Math.floor(rr.damage),
              sharePercent: typeof rr.sharePercent === "number" ? rr.sharePercent : 0,
            });
          }
        }
      }
      history.push({
        bossId: typeof rec.bossId === "string" ? rec.bossId : undefined,
        bossName: rec.bossName,
        maxHp: Math.floor(rec.maxHp),
        remainingHp: typeof rec.remainingHp === "number" ? Math.floor(rec.remainingHp) : 0,
        outcome: rec.outcome === "escaped" ? "escaped" : "defeated",
        defeatedAt:
          typeof rec.defeatedAt === "number" && Number.isFinite(rec.defeatedAt)
            ? Math.floor(rec.defeatedAt)
            : 0,
        finisherJid: typeof rec.finisherJid === "string" ? rec.finisherJid : null,
        rankings,
      });
    }
  }

  return { active, respawnAt, history };
}

export function serializePersistedWorldBossState(
  active: ActiveWorldBoss | null,
  respawnAt: number,
  history: DefeatedBossRecord[],
): Prisma.InputJsonValue {
  const damageObj: Record<string, number> = {};
  if (active) {
    for (const [jid, dmg] of active.damageByUser.entries()) {
      if (dmg > 0) damageObj[jid] = dmg;
    }
  }

  return {
    active: active
      ? {
          specId: active.spec.id,
          maxHp: active.spec.maxHp,
          currentHp: active.currentHp,
          spawnedAt: active.spawnedAt,
          expiresAt: active.expiresAt,
          hitsCount: active.hitsCount,
          damageByUser: damageObj,
        }
      : null,
    respawnAt: Math.max(0, Math.floor(respawnAt)),
    history: history.slice(0, WORLD_BOSS_HISTORY_LIMIT).map((h) => ({
      bossId: h.bossId ?? null,
      bossName: h.bossName,
      maxHp: h.maxHp,
      remainingHp: h.remainingHp ?? 0,
      outcome: h.outcome,
      defeatedAt: h.defeatedAt,
      finisherJid: h.finisherJid,
      rankings: h.rankings.slice(0, 15).map((r) => ({
        userJid: r.userJid,
        damage: r.damage,
        sharePercent: r.sharePercent,
      })),
    })),
  };
}
