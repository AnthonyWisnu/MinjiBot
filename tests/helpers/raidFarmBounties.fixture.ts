import type { GroupMemberProfile, TenantGroup } from "@prisma/client";
import { RaidFarmBuffBountyService } from "../../src/services/rpg/raidFarmBuffBounty.service";
import { DEFAULT_GROUP_TREASURY } from "../../src/services/rpg/rpgEconomy.service";

export function createHarness(
  initial: Partial<GroupMemberProfile>[] = [],
  opts: {
    fixedInt?: (min: number, max: number) => number;
    fixedChance?: boolean;
    treasuryBalance?: bigint;
  } = {},
) {
  const profiles = new Map<string, GroupMemberProfile>();
  let seq = 1;
  let treasuryBalance = opts.treasuryBalance ?? DEFAULT_GROUP_TREASURY;
  let groupEventState: unknown = {};

  const makeProfile = (p: Partial<GroupMemberProfile>): GroupMemberProfile => ({
    id: p.id ?? `p_${String(seq++)}`,
    groupJid: p.groupJid ?? "120@g.us",
    userJid: p.userJid ?? "6281@s.whatsapp.net",
    displayName: p.displayName ?? null,
    pointsBalance: p.pointsBalance ?? 100,
    limitBalance: p.limitBalance ?? 100,
    reservedLimit: p.reservedLimit ?? 0,
    experience: p.experience ?? (p.level !== undefined ? 0 : 5_000),
    moneyBalance: p.moneyBalance ?? 100_000_000n,
    bankBalance: p.bankBalance ?? 0n,
    totalMoneyEarned: p.totalMoneyEarned ?? 100_000_000n,
    level: p.level ?? 10,
    totalPointsEarned: p.totalPointsEarned ?? 100,
    totalLimitsEarned: p.totalLimitsEarned ?? 100,
    totalGamesPlayed: p.totalGamesPlayed ?? 0,
    totalGamesWon: p.totalGamesWon ?? 0,
    currentStreak: p.currentStreak ?? 0,
    longestStreak: p.longestStreak ?? 0,
    lastDailyClaimAt: null,
    lastWeeklyClaimAt: null,
    lastMonthlyClaimAt: null,
    rpgState: p.rpgState ?? null,
    partnerJid: null,
    partnerSince: null,
    messageCount: p.messageCount ?? 0,
    lastActiveAt: new Date(),
    createdAt: new Date("1969-12-01T00:00:00Z"),
    updatedAt: new Date(),
  });

  for (const item of initial) {
    const built = makeProfile(item);
    profiles.set(built.id, built);
  }

  const findOrCreate = (groupJid: string, userJid: string): Promise<GroupMemberProfile> => {
    for (const p of profiles.values()) {
      if (p.groupJid === groupJid && p.userJid === userJid) return Promise.resolve(p);
    }
    const built = makeProfile({ groupJid, userJid });
    profiles.set(built.id, built);
    return Promise.resolve(built);
  };

  const findByGroupAndUser = (
    groupJid: string,
    userJid: string,
  ): Promise<GroupMemberProfile | null> => {
    for (const p of profiles.values()) {
      if (p.groupJid === groupJid && p.userJid === userJid) return Promise.resolve(p);
    }
    return Promise.resolve(null);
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
    for (const k of ["experience", "pointsBalance", "limitBalance"] as const) {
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
      updateMany: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const found = profiles.get(args.where.id as string);
        if (!found) return Promise.resolve({ count: 0 });
        const cond = args.where.moneyBalance as { gte?: bigint } | undefined;
        if (cond?.gte !== undefined && found.moneyBalance < cond.gte) {
          return Promise.resolve({ count: 0 });
        }
        applyData(found, args.data);
        return Promise.resolve({ count: 1 });
      },
      findUniqueOrThrow: (args: { where: Record<string, unknown> }) => {
        const found = profiles.get(args.where.id as string);
        if (!found) throw new Error("Not found");
        return Promise.resolve(found);
      },
      update: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const found = profiles.get(args.where.id as string);
        if (!found) throw new Error("Not found");
        return Promise.resolve(applyData(found, args.data));
      },
    },
    tenantGroup: {
      findUnique: () =>
        Promise.resolve({
          groupJid: "120@g.us",
          treasuryBalance,
          groupEventState,
        } as unknown as TenantGroup),
      update: (args: { data: Record<string, unknown> }) => {
        if (typeof args.data.treasuryBalance === "bigint") {
          treasuryBalance = args.data.treasuryBalance;
        }
        if ("groupEventState" in args.data) {
          groupEventState = args.data.groupEventState;
        }
        return Promise.resolve({
          groupJid: "120@g.us",
          treasuryBalance,
          groupEventState,
        } as unknown as TenantGroup);
      },
    },
  };

  const service = new RaidFarmBuffBountyService(
    { findOrCreate, findByGroupAndUser },
    { create: () => Promise.resolve({}) },
    {
      intBetween: (min, max) => (opts.fixedInt ? opts.fixedInt(min, max) : min),
      chance: () => opts.fixedChance ?? true,
    },
    {
      $transaction: async <T>(fn: (txArg: typeof tx) => Promise<T>): Promise<T> => fn(tx),
    },
  );

  return { service, profiles, getTreasury: () => treasuryBalance };
}
