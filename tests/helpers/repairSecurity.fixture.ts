import type { GroupMemberProfile, TenantGroup } from "@prisma/client";
import { buildMemberProfile, buildTenantGroup } from "./factories";

export const GROUP_JID = "120363999000@g.us";

export const USER_A = "628111111111@s.whatsapp.net";

export const USER_B = "628222222222@s.whatsapp.net";

export function createFullHarness(
  seedProfiles: Partial<GroupMemberProfile>[] = [],
  initialTreasury = 20_000_000_000_000n,
) {
  const profiles = new Map<string, GroupMemberProfile>();
  const txLogs: Array<Record<string, unknown>> = [];
  let tenant: TenantGroup = buildTenantGroup({
    groupJid: GROUP_JID,
    treasuryBalance: initialTreasury,
    worldBossState: null,
    groupEventState: null,
  });

  for (let i = 0; i < seedProfiles.length; i += 1) {
    const p = buildMemberProfile({
      id: `prof-${String(i + 1)}`,
      groupJid: GROUP_JID,
      userJid: i === 0 ? USER_A : USER_B,
      ...seedProfiles[i],
    });
    profiles.set(`${p.groupJid}:${p.userJid}`, p);
  }

  const findOrCreate = (groupJid: string, userJid: string): Promise<GroupMemberProfile> => {
    const key = `${groupJid}:${userJid}`;
    const existing = profiles.get(key);
    if (existing) return Promise.resolve({ ...existing });
    const created = buildMemberProfile({
      id: `prof-${String(profiles.size + 1)}`,
      groupJid,
      userJid,
    });
    profiles.set(key, created);
    return Promise.resolve({ ...created });
  };

  const applyUpdateData = (target: GroupMemberProfile, data: Record<string, unknown>): GroupMemberProfile => {
    const next: GroupMemberProfile = { ...target };
    for (const field of ["moneyBalance", "bankBalance", "totalMoneyEarned"] as const) {
      const val = data[field] as { increment?: bigint; decrement?: bigint } | bigint | undefined;
      if (typeof val === "bigint") next[field] = val;
      else if (val && typeof val === "object") {
        if (val.increment !== undefined) next[field] += val.increment;
        if (val.decrement !== undefined) next[field] -= val.decrement;
      }
    }
    for (const field of [
      "pointsBalance",
      "totalPointsEarned",
      "limitBalance",
      "totalLimitsEarned",
      "experience",
    ] as const) {
      const val = data[field] as { increment?: number; decrement?: number } | number | undefined;
      if (typeof val === "number") next[field] = val;
      else if (val && typeof val === "object") {
        if (val.increment !== undefined) next[field] += val.increment;
        if (val.decrement !== undefined) next[field] -= val.decrement;
      }
    }
    if (typeof data.currentStreak === "number") next.currentStreak = data.currentStreak;
    if (typeof data.longestStreak === "number") next.longestStreak = data.longestStreak;
    if (data.lastDailyClaimAt instanceof Date || data.lastDailyClaimAt === null) {
      next.lastDailyClaimAt = data.lastDailyClaimAt;
    }
    if ("rpgState" in data) {
      next.rpgState = data.rpgState as GroupMemberProfile["rpgState"];
    }
    profiles.set(`${next.groupJid}:${next.userJid}`, next);
    return { ...next };
  };

  const matchesWhere = (p: GroupMemberProfile, where: Record<string, unknown>): boolean => {
    if (typeof where.id === "string" && p.id !== where.id) return false;
    const moneyCond = where.moneyBalance as { gte?: bigint } | undefined;
    if (moneyCond?.gte !== undefined && p.moneyBalance < moneyCond.gte) return false;
    const bankCond = where.bankBalance as { gte?: bigint } | undefined;
    if (bankCond?.gte !== undefined && p.bankBalance < bankCond.gte) return false;
    if (Array.isArray(where.OR)) {
      const orMatched = where.OR.some((clause: Record<string, unknown>) => {
        if ("lastDailyClaimAt" in clause) {
          const cond = clause.lastDailyClaimAt as { lt?: Date } | null;
          if (cond === null) return p.lastDailyClaimAt === null;
          if (cond && typeof cond === "object" && cond.lt instanceof Date) {
            return p.lastDailyClaimAt !== null && p.lastDailyClaimAt < cond.lt;
          }
        }
        return false;
      });
      if (!orMatched) return false;
    }
    return true;
  };

  const findById = (id: unknown): GroupMemberProfile | undefined =>
    Array.from(profiles.values()).find((p) => p.id === id);

  const txObj = {
    groupMemberProfile: {
      findUniqueOrThrow: (args: { where: Record<string, unknown> }) => {
        const found = findById(args.where.id);
        if (!found) return Promise.reject(new Error("Profile not found"));
        return Promise.resolve({ ...found });
      },
      update: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const found = findById(args.where.id);
        if (!found) return Promise.reject(new Error("Profile not found"));
        return Promise.resolve(applyUpdateData(found, args.data));
      },
      updateMany: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const found = findById(args.where.id);
        if (!found || !matchesWhere(found, args.where)) {
          return Promise.resolve({ count: 0 });
        }
        applyUpdateData(found, args.data);
        return Promise.resolve({ count: 1 });
      },
    },
    tenantGroup: {
      findUnique: () => Promise.resolve({ ...tenant }),
      update: (args: { data: Record<string, unknown> }) => {
        if (typeof args.data.treasuryBalance === "bigint") {
          tenant = { ...tenant, treasuryBalance: args.data.treasuryBalance };
        }
        if ("worldBossState" in args.data) {
          tenant = {
            ...tenant,
            worldBossState: args.data.worldBossState as TenantGroup["worldBossState"],
          };
        }
        return Promise.resolve({ ...tenant });
      },
    },
    groupMemberTransaction: {
      createMany: (args: { data: Record<string, unknown>[] }) => {
        txLogs.push(...args.data);
        return Promise.resolve({ count: args.data.length });
      },
    },
  };

  const profileRepo = {
    findOrCreate: (g: string, u: string) => findOrCreate(g, u),
    findByGroupAndUser: (g: string, u: string) => Promise.resolve(profiles.get(`${g}:${u}`) ?? null),
    updateBalances: (id: string, data: Record<string, unknown>) => {
      const found = findById(id);
      if (!found) return Promise.reject(new Error("Profile not found"));
      return Promise.resolve(applyUpdateData(found, data));
    },
  };

  const txRepo = {
    create: (data: Record<string, unknown>) => {
      txLogs.push(data);
      return Promise.resolve(data);
    },
  };

  const db = {
    $transaction: <T>(fn: (tx: typeof txObj) => Promise<T>): Promise<T> => fn(txObj),
    tenantGroup: txObj.tenantGroup,
  };

  return {
    profiles,
    txLogs,
    getTenant: () => tenant,
    profileRepo,
    txRepo,
    db,
  };
}
