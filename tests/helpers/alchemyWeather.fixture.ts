import type { GroupMemberProfile, TenantGroup } from "@prisma/client";
import { buildMemberProfile, buildTenantGroup } from "./factories";

export const GROUP_JID = "120363999000333333@g.us";

export const USER_A = "628111000444@s.whatsapp.net";

export function createFase3Harness(
  seeds: Partial<GroupMemberProfile>[],
  opts: {
    treasury?: bigint;
    intValue?: (min: number, max: number) => number;
    chanceValue?: boolean;
  } = {},
) {
  const profiles = new Map<string, GroupMemberProfile>();
  let tenant = buildTenantGroup({
    groupJid: GROUP_JID,
    treasuryBalance: opts.treasury ?? 20_000_000_000_000n,
    groupEventState: null,
  });
  let seq = 1;

  for (const seed of seeds) {
    const built = buildMemberProfile({
      id: seed.id ?? `p3_${String(seq++)}`,
      groupJid: seed.groupJid ?? GROUP_JID,
      userJid: seed.userJid ?? USER_A,
      level: seed.level ?? 30,
      experience: seed.experience ?? 20_000,
      moneyBalance: seed.moneyBalance ?? 1_000_000_000n,
      totalMoneyEarned: seed.totalMoneyEarned ?? 1_000_000_000n,
      ...seed,
    });
    profiles.set(built.userJid, built);
  }

  const findOrCreate = (groupJid: string, userJid: string): Promise<GroupMemberProfile> => {
    const existing = profiles.get(userJid);
    if (existing) return Promise.resolve(existing);
    const created = buildMemberProfile({
      id: `p3_${String(seq++)}`,
      groupJid,
      userJid,
      moneyBalance: 100_000_000n,
      totalMoneyEarned: 100_000_000n,
    });
    profiles.set(userJid, created);
    return Promise.resolve(created);
  };

  const findByGroupAndUser = (
    _groupJid: string,
    userJid: string,
  ): Promise<GroupMemberProfile | null> => Promise.resolve(profiles.get(userJid) ?? null);

  const applyProfileData = (target: GroupMemberProfile, data: Record<string, unknown>) => {
    const next = { ...target };
    for (const k of ["moneyBalance", "bankBalance", "totalMoneyEarned"] as const) {
      const val = data[k] as { increment?: bigint; decrement?: bigint } | bigint | undefined;
      if (typeof val === "bigint") next[k] = val;
      else if (val && typeof val === "object") {
        if (val.increment !== undefined) next[k] += val.increment;
        if (val.decrement !== undefined) next[k] -= val.decrement;
      }
    }
    const xpVal = data.experience as { increment?: number } | number | undefined;
    if (typeof xpVal === "number") next.experience = xpVal;
    else if (xpVal && typeof xpVal === "object" && xpVal.increment !== undefined) {
      next.experience += xpVal.increment;
    }
    if ("rpgState" in data) {
      next.rpgState = data.rpgState as GroupMemberProfile["rpgState"];
    }
    profiles.set(next.userJid, next);
    return next;
  };

  const tenantGroupStore = {
    findUnique: () => Promise.resolve(tenant),
    update: (args: { data: Record<string, unknown> }) => {
      const bal = args.data.treasuryBalance as { decrement?: bigint } | bigint | undefined;
      if (typeof bal === "bigint") {
        tenant = { ...tenant, treasuryBalance: bal };
      } else if (bal && typeof bal === "object" && bal.decrement !== undefined) {
        tenant = { ...tenant, treasuryBalance: tenant.treasuryBalance - bal.decrement };
      }
      if ("groupEventState" in args.data) {
        tenant = { ...tenant, groupEventState: args.data.groupEventState as TenantGroup["groupEventState"] };
      }
      if ("worldBossState" in args.data) {
        tenant = { ...tenant, worldBossState: args.data.worldBossState as TenantGroup["worldBossState"] };
      }
      return Promise.resolve(tenant);
    },
    updateMany: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
      const cond = args.where.treasuryBalance as { gte?: bigint } | undefined;
      if (cond?.gte !== undefined && tenant.treasuryBalance < cond.gte) {
        return Promise.resolve({ count: 0 });
      }
      const bal = args.data.treasuryBalance as { decrement?: bigint } | bigint | undefined;
      if (typeof bal === "bigint") {
        tenant = { ...tenant, treasuryBalance: bal };
      } else if (bal && typeof bal === "object" && bal.decrement !== undefined) {
        tenant = { ...tenant, treasuryBalance: tenant.treasuryBalance - bal.decrement };
      }
      return Promise.resolve({ count: 1 });
    },
  };

  const tx = {
    groupMemberProfile: {
      update: (args: { where: { id: string }; data: Record<string, unknown> }) => {
        const found = [...profiles.values()].find((p) => p.id === args.where.id);
        if (!found) throw new Error("Profile not found");
        return Promise.resolve(applyProfileData(found, args.data));
      },
      updateMany: (args: {
        where: { id: string; moneyBalance?: { gte?: bigint } };
        data: Record<string, unknown>;
      }) => {
        const found = [...profiles.values()].find((p) => p.id === args.where.id);
        if (!found) return Promise.resolve({ count: 0 });
        if (args.where.moneyBalance?.gte && found.moneyBalance < args.where.moneyBalance.gte) {
          return Promise.resolve({ count: 0 });
        }
        applyProfileData(found, args.data);
        return Promise.resolve({ count: 1 });
      },
      findUniqueOrThrow: (args: { where: { id: string } }) => {
        const found = [...profiles.values()].find((p) => p.id === args.where.id);
        if (!found) throw new Error("Profile not found");
        return Promise.resolve(found);
      },
    },
    tenantGroup: tenantGroupStore,
  };

  const random = {
    intBetween: (min: number, max: number) => (opts.intValue ? opts.intValue(min, max) : min),
    chance: () => opts.chanceValue ?? true,
  };

  const db = {
    tenantGroup: tenantGroupStore,
    $transaction: <T>(fn: (txArg: typeof tx) => Promise<T>): Promise<T> => fn(tx),
  };

  return {
    profiles,
    getTenant: () => tenant,
    profileRepo: { findOrCreate, findByGroupAndUser },
    txRepo: { create: () => Promise.resolve({}) },
    random,
    db,
  };
}
