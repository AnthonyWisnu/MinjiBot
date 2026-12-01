import type { GroupMemberProfile, TenantGroup } from "@prisma/client";
import { buildMemberProfile, buildTenantGroup } from "./factories";

export const GROUP_JID = "120363999000444444@g.us";

export const USER_A = "628111000555@s.whatsapp.net";

export const USER_B = "628111000666@s.whatsapp.net";

function applyNumericField(current: bigint | number, op: unknown): bigint | number {
  if (typeof op === "bigint" || typeof op === "number") return op;
  if (op && typeof op === "object") {
    const rec = op as Record<string, unknown>;
    if (
      "increment" in rec &&
      (typeof rec.increment === "bigint" || typeof rec.increment === "number")
    ) {
      return typeof current === "bigint"
        ? current + BigInt(rec.increment)
        : current + Number(rec.increment);
    }
    if (
      "decrement" in rec &&
      (typeof rec.decrement === "bigint" || typeof rec.decrement === "number")
    ) {
      return typeof current === "bigint"
        ? current - BigInt(rec.decrement)
        : current - Number(rec.decrement);
    }
  }
  return current;
}

export function createFase4Harness(
  seeds: Partial<GroupMemberProfile>[],
  opts: {
    treasury?: bigint;
    intValue?: (min: number, max: number) => number;
    chanceValue?: boolean;
  } = {},
) {
  const profiles = new Map<string, GroupMemberProfile>();
  let tenant: TenantGroup = buildTenantGroup({
    groupJid: GROUP_JID,
    treasuryBalance: opts.treasury ?? 20_000_000_000_000n,
    groupEventState: null,
  });
  let seq = 1;

  for (const seed of seeds) {
    const built = buildMemberProfile({
      id: seed.id ?? `p4_${String(seq++)}`,
      groupJid: seed.groupJid ?? GROUP_JID,
      userJid: seed.userJid ?? USER_A,
      level: seed.level ?? 45,
      experience: seed.experience ?? (seed.level !== undefined ? 0 : 50_000),
      moneyBalance: seed.moneyBalance ?? 5_000_000_000n,
      totalMoneyEarned: seed.totalMoneyEarned ?? 5_000_000_000n,
      ...seed,
    });
    profiles.set(built.userJid, built);
  }

  const findOrCreate = (groupJid: string, userJid: string): Promise<GroupMemberProfile> => {
    const existing = profiles.get(userJid);
    if (existing) return Promise.resolve(existing);
    const created = buildMemberProfile({
      id: `p4_${String(seq++)}`,
      groupJid,
      userJid,
      moneyBalance: 100_000_000n,
      totalMoneyEarned: 100_000_000n,
    });
    profiles.set(userJid, created);
    return Promise.resolve(created);
  };

  const updateProfile = (args: {
    where: Record<string, unknown>;
    data: Record<string, unknown>;
  }) => {
    const byId =
      typeof args.where.id === "string"
        ? Array.from(profiles.values()).find((p) => p.id === args.where.id)
        : undefined;
    const byPair = args.where.groupJid_userJid as { userJid?: string } | undefined;
    const target = byId ?? (byPair?.userJid ? profiles.get(byPair.userJid) : undefined);
    if (!target) {
      throw new Error("Profile not found in test harness");
    }
    const next: GroupMemberProfile = { ...target };
    if ("moneyBalance" in args.data) {
      next.moneyBalance = applyNumericField(
        target.moneyBalance,
        args.data.moneyBalance,
      ) as bigint;
    }
    if ("bankBalance" in args.data) {
      next.bankBalance = applyNumericField(target.bankBalance, args.data.bankBalance) as bigint;
    }
    if ("totalMoneyEarned" in args.data) {
      next.totalMoneyEarned = applyNumericField(
        target.totalMoneyEarned,
        args.data.totalMoneyEarned,
      ) as bigint;
    }
    if ("experience" in args.data) {
      next.experience = applyNumericField(target.experience, args.data.experience) as number;
    }
    if ("level" in args.data && typeof args.data.level === "number") {
      next.level = args.data.level;
    }
    if ("rpgState" in args.data) {
      next.rpgState = args.data.rpgState as GroupMemberProfile["rpgState"];
    }
    if ("lastDailyClaimAt" in args.data) {
      next.lastDailyClaimAt = args.data.lastDailyClaimAt as Date | null;
    }
    if ("currentStreak" in args.data && typeof args.data.currentStreak === "number") {
      next.currentStreak = args.data.currentStreak;
    }
    if ("limitBalance" in args.data) {
      next.limitBalance = applyNumericField(target.limitBalance, args.data.limitBalance) as number;
    }
    if ("pointsBalance" in args.data) {
      next.pointsBalance = applyNumericField(
        target.pointsBalance,
        args.data.pointsBalance,
      ) as number;
    }
    profiles.set(next.userJid, next);
    return Promise.resolve(next);
  };

  const tx = {
    groupMemberProfile: {
      findMany: () => Promise.resolve(Array.from(profiles.values())),
      update: updateProfile,
      updateMany: async (args: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => {
        const target = Array.from(profiles.values()).find((p) => p.id === args.where.id);
        if (!target) return { count: 0 };
        const minMoney = (args.where.moneyBalance as { gte?: bigint } | undefined)?.gte;
        if (minMoney !== undefined && target.moneyBalance < minMoney) return { count: 0 };
        await updateProfile({ where: { id: target.id }, data: args.data });
        return { count: 1 };
      },
      findUniqueOrThrow: (args: { where: Record<string, unknown> }) => {
        const found = Array.from(profiles.values()).find((p) => p.id === args.where.id);
        if (!found) throw new Error("Missing profile");
        return Promise.resolve(found);
      },
    },
    tenantGroup: {
      findUnique: () => Promise.resolve(tenant),
      findUniqueOrThrow: () => Promise.resolve(tenant),
      update: (args: { data: Record<string, unknown> }) => {
        const nextTreasury =
          "treasuryBalance" in args.data
            ? (applyNumericField(tenant.treasuryBalance, args.data.treasuryBalance) as bigint)
            : tenant.treasuryBalance;
        const nextGroupEventState =
          args.data.groupEventState !== undefined
            ? (args.data.groupEventState as TenantGroup["groupEventState"])
            : tenant.groupEventState;
        tenant = {
          ...tenant,
          treasuryBalance: nextTreasury,
          groupEventState: nextGroupEventState,
        };
        return Promise.resolve(tenant);
      },
    },
  };

  const db = {
    $transaction: async <T>(fn: (trx: typeof tx) => Promise<T>): Promise<T> => fn(tx),
    groupMemberProfile: tx.groupMemberProfile,
    tenantGroup: tx.tenantGroup,
  };

  const random = {
    intBetween: (min: number, max: number) =>
      opts.intValue ? opts.intValue(min, max) : Math.floor((min + max) / 2),
    chance: () => opts.chanceValue ?? false,
  };

  return {
    profiles,
    getTenant: () => tenant,
    profileRepo: {
      findOrCreate,
      updateBalances: (id: string, data: Record<string, unknown>) =>
        tx.groupMemberProfile.update({ where: { id }, data }),
      findByGroupAndUser: (_g: string, u: string) => Promise.resolve(profiles.get(u) ?? null),
      findAllByGroup: () => Promise.resolve(Array.from(profiles.values())),
    },
    txRepo: { create: () => Promise.resolve({}) },
    db,
    random,
  };
}
