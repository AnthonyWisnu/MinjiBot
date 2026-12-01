import type { GroupMemberProfile, TenantGroup } from "@prisma/client";
import { buildMemberProfile, buildTenantGroup } from "./factories";

export function createArenaHarness(initial: Partial<GroupMemberProfile>[] = []) {
  const profiles = new Map<string, GroupMemberProfile>();
  let seq = 1;
  let tenant: TenantGroup = buildTenantGroup({
    groupJid: "120@g.us",
    treasuryBalance: 50_000_000n,
  });

  for (const item of initial) {
    const built = buildMemberProfile({
      id: item.id ?? `p_${String(seq++)}`,
      groupJid: item.groupJid ?? "120@g.us",
      userJid: item.userJid ?? `62800${String(seq)}@s.whatsapp.net`,
      moneyBalance: item.moneyBalance ?? 100_000_000n,
      pointsBalance: item.pointsBalance ?? 1_000,
      experience: item.experience ?? 1_000,
      level: item.level ?? 15,
      createdAt: new Date("1969-12-01T00:00:00Z"),
      ...item,
    });
    profiles.set(built.id, built);
  }

  const findOrCreate = async (groupJid: string, userJid: string): Promise<GroupMemberProfile> => {
    for (const p of profiles.values()) {
      if (p.groupJid === groupJid && p.userJid === userJid) return p;
    }
    const built = buildMemberProfile({
      id: `p_${String(seq++)}`,
      groupJid,
      userJid,
      moneyBalance: 100_000_000n,
      pointsBalance: 1_000,
    });
    profiles.set(built.id, built);
    return Promise.resolve(built);
  };

  const applyData = (target: GroupMemberProfile, data: Record<string, unknown>) => {
    const next = { ...target };
    for (const k of ["moneyBalance", "bankBalance", "totalMoneyEarned"] as const) {
      const val = data[k] as { increment?: bigint; decrement?: bigint } | bigint | undefined;
      if (typeof val === "bigint") next[k] = val;
      else if (val && typeof val === "object") {
        if (val.increment !== undefined) next[k] = next[k] + val.increment;
        if (val.decrement !== undefined) next[k] = next[k] - val.decrement;
      }
    }
    for (const k of [
      "pointsBalance",
      "totalPointsEarned",
      "experience",
      "limitBalance",
      "totalLimitsEarned",
    ] as const) {
      const val = data[k] as { increment?: number; decrement?: number } | number | undefined;
      if (typeof val === "number") next[k] = val;
      else if (val && typeof val === "object") {
        if (val.increment !== undefined) next[k] = next[k] + val.increment;
        if (val.decrement !== undefined) next[k] = next[k] - val.decrement;
      }
    }
    if ("rpgState" in data) {
      next.rpgState = data.rpgState as GroupMemberProfile["rpgState"];
    }
    profiles.set(next.id, next);
    return next;
  };

  const tx = {
    groupMemberProfile: {
      update: async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const found = profiles.get(args.where.id as string);
        if (!found) throw new Error("Profile not found");
        return Promise.resolve(applyData(found, args.data));
      },
      updateMany: async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const found = profiles.get(args.where.id as string);
        if (!found) return Promise.resolve({ count: 0 });
        const moneyCond = args.where.moneyBalance as { gte?: bigint } | undefined;
        if (moneyCond?.gte !== undefined && found.moneyBalance < moneyCond.gte) {
          return Promise.resolve({ count: 0 });
        }
        const ptsCond = args.where.pointsBalance as { gte?: number } | undefined;
        if (ptsCond?.gte !== undefined && found.pointsBalance < ptsCond.gte) {
          return Promise.resolve({ count: 0 });
        }
        applyData(found, args.data);
        return Promise.resolve({ count: 1 });
      },
      findUniqueOrThrow: async (args: { where: Record<string, unknown> }) => {
        const found = profiles.get(args.where.id as string);
        if (!found) throw new Error("Profile not found");
        return Promise.resolve(found);
      },
    },
    tenantGroup: {
      findUnique: async () => Promise.resolve({ ...tenant }),
      update: async (args: { data: { treasuryBalance?: bigint } }) => {
        if (typeof args.data.treasuryBalance === "bigint") {
          tenant = { ...tenant, treasuryBalance: args.data.treasuryBalance };
        }
        return Promise.resolve({ ...tenant });
      },
    },
  };

  const profileRepo = {
    findOrCreate,
    listRecentActiveProfiles: async (groupJid: string, excludeUserJid: string, limit = 10) => {
      return Promise.resolve(
        Array.from(profiles.values())
          .filter((p) => p.groupJid === groupJid && p.userJid !== excludeUserJid)
          .slice(0, limit),
      );
    },
  };

  const db = {
    $transaction: async <T,>(fn: (arg: typeof tx) => Promise<T>) => fn(tx),
  };

  return { profiles, getTenant: () => tenant, profileRepo, db };
}
