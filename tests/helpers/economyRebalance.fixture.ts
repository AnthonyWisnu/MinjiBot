import assert from "node:assert/strict";
import type { GroupMemberProfile, TenantGroup } from "@prisma/client";
import { TenantStatus } from "@prisma/client";
import { createDefaultRpgState, serializeRpgState } from "../../src/services/rpg/rpgState";
import { DEFAULT_GROUP_TREASURY } from "../../src/services/rpg/rpgEconomy.service";

export const GROUP_JID = "120363999000@g.us";

export function must<T>(val: T | undefined, label = "Expected value to be defined"): T {
  assert.ok(val !== undefined, label);
  return val;
}

export function buildProfile(
  overrides: Partial<GroupMemberProfile> & { userJid: string },
): GroupMemberProfile {
  const now = new Date("2026-11-29T03:00:00.000Z");
  return {
    id: `prof-${overrides.userJid}`,
    groupJid: GROUP_JID,
    displayName: null,
    pointsBalance: 100,
    limitBalance: 100,
    reservedLimit: 0,
    experience: 1_000,
    level: 15,
      createdAt: new Date("1969-12-01T00:00:00Z"),
    moneyBalance: 1_000_000n,
    bankBalance: 0n,
    totalMoneyEarned: 1_000_000n,
    totalPointsEarned: 100,
    totalLimitsEarned: 100,
    totalGamesPlayed: 0,
    totalGamesWon: 0,
    currentStreak: 0,
    longestStreak: 0,
    lastDailyClaimAt: null,
    lastWeeklyClaimAt: null,
    lastMonthlyClaimAt: null,
    rpgState: serializeRpgState(createDefaultRpgState()) as GroupMemberProfile["rpgState"],
    partnerJid: null,
    partnerSince: null,
    messageCount: 10,
    lastActiveAt: now,
    updatedAt: now,
    ...overrides,
  };
}

export function createUnifiedEconomyHarness(
  initialProfiles: GroupMemberProfile[],
  treasuryInit = DEFAULT_GROUP_TREASURY,
) {
  const profiles = new Map<string, GroupMemberProfile>(
    initialProfiles.map((p) => [`${p.groupJid}:${p.userJid}`, { ...p }]),
  );
  const firstProfile = initialProfiles[0];
  let tenant: TenantGroup = {
    id: "t-1",
    groupJid: GROUP_JID,
    tenantCode: "MNJ-TEST",
    name: "Test Group",
    status: TenantStatus.ACTIVE,
    isBlocked: false,
    ownerJid: firstProfile ? firstProfile.userJid : "6281000@s.whatsapp.net",
    expiresAt: new Date("2027-01-01T00:00:00Z"),
    treasuryBalance: treasuryInit,
    groupEventState: null as TenantGroup["groupEventState"],
    createdAt: new Date(),
    updatedAt: new Date(),
  } as TenantGroup;
  const ledger: { userJid: string; amount: bigint; type: string; note?: string }[] = [];

  const findById = (id: string): GroupMemberProfile => {
    for (const p of profiles.values()) {
      if (p.id === id) return p;
    }
    throw new Error(`Profile not found: ${id}`);
  };

  const applyNumField = (cur: bigint, patch: unknown): bigint => {
    if (typeof patch === "bigint") return patch;
    if (patch && typeof patch === "object") {
      const op = patch as { increment?: bigint; decrement?: bigint };
      if (op.increment !== undefined) return cur + op.increment;
      if (op.decrement !== undefined) return cur - op.decrement;
    }
    return cur;
  };

  const applyIntField = (cur: number, patch: unknown): number => {
    if (typeof patch === "number") return patch;
    if (patch && typeof patch === "object") {
      const op = patch as { increment?: number; decrement?: number };
      if (op.increment !== undefined) return cur + op.increment;
      if (op.decrement !== undefined) return cur - op.decrement;
    }
    return cur;
  };

  const applyUpdate = (
    p: GroupMemberProfile,
    data: Record<string, unknown>,
  ): GroupMemberProfile => {
    const updated: GroupMemberProfile = {
      ...p,
      moneyBalance: applyNumField(p.moneyBalance, data.moneyBalance),
      bankBalance: applyNumField(p.bankBalance, data.bankBalance),
      totalMoneyEarned: applyNumField(p.totalMoneyEarned, data.totalMoneyEarned),
      pointsBalance: applyIntField(p.pointsBalance, data.pointsBalance),
      totalPointsEarned: applyIntField(p.totalPointsEarned, data.totalPointsEarned),
      limitBalance: applyIntField(p.limitBalance, data.limitBalance),
      totalLimitsEarned: applyIntField(p.totalLimitsEarned, data.totalLimitsEarned),
      experience: applyIntField(p.experience, data.experience),
      currentStreak: applyIntField(p.currentStreak, data.currentStreak),
      longestStreak: applyIntField(p.longestStreak, data.longestStreak),
      lastDailyClaimAt:
        data.lastDailyClaimAt instanceof Date ? data.lastDailyClaimAt : p.lastDailyClaimAt,
      rpgState:
        data.rpgState !== undefined
          ? data.rpgState
          : p.rpgState,
    };
    profiles.set(`${p.groupJid}:${p.userJid}`, updated);
    return { ...updated };
  };

  const profileRepo = {
    updateBalances: async (id: string, data: Record<string, unknown>) => applyUpdate(findById(id), data),
    findOrCreate: (groupJid: string, userJid: string): Promise<GroupMemberProfile> => {
      const key = `${groupJid}:${userJid}`;
      const existing = profiles.get(key);
      if (existing) return Promise.resolve({ ...existing });
      const created = buildProfile({ groupJid, userJid });
      profiles.set(key, created);
      return Promise.resolve({ ...created });
    },
    findByGroupAndUser: (groupJid: string, userJid: string): Promise<GroupMemberProfile | null> => {
      const found = profiles.get(`${groupJid}:${userJid}`);
      return Promise.resolve(found ? { ...found } : null);
    },
    findById: (id: string): Promise<GroupMemberProfile | null> => {
      for (const p of profiles.values()) {
        if (p.id === id) return Promise.resolve({ ...p });
      }
      return Promise.resolve(null);
    },
    listAllByGroup: (groupJid: string): Promise<GroupMemberProfile[]> =>
      Promise.resolve(
        Array.from(profiles.values())
          .filter((p) => p.groupJid === groupJid)
          .map((p) => ({ ...p })),
      ),
    listRecentActiveProfiles: (
      groupJid: string,
      excludeUserJid: string,
      limit = 15,
    ): Promise<GroupMemberProfile[]> =>
      Promise.resolve(
        Array.from(profiles.values())
          .filter((p) => p.groupJid === groupJid && p.userJid !== excludeUserJid)
          .slice(0, limit)
          .map((p) => ({ ...p })),
      ),
    listByGroupAndUsers: (groupJid: string, userJids: string[]): Promise<GroupMemberProfile[]> =>
      Promise.resolve(
        Array.from(profiles.values()).filter(
          (p) => p.groupJid === groupJid && userJids.includes(p.userJid),
        ),
      ),
    listTopByWealth: (groupJid: string, limit = 10): Promise<GroupMemberProfile[]> =>
      Promise.resolve(
        Array.from(profiles.values())
          .filter((p) => p.groupJid === groupJid)
          .sort((a, b) =>
            b.moneyBalance + b.bankBalance > a.moneyBalance + a.bankBalance ? 1 : -1,
          )
          .slice(0, limit),
      ),
    getPositionByWealth: (): Promise<number> => Promise.resolve(1),
    getPositionByExperience: (): Promise<number> => Promise.resolve(1),
    getPositionByLevel: (): Promise<number> => Promise.resolve(1),
    listTopByExperience: (): Promise<GroupMemberProfile[]> => Promise.resolve([]),
    listTopByPoints: (): Promise<GroupMemberProfile[]> => Promise.resolve([]),
    listTopByLevel: (): Promise<GroupMemberProfile[]> => Promise.resolve([]),
    listTopByGamesWon: (): Promise<GroupMemberProfile[]> => Promise.resolve([]),
    listTopByDonated: (): Promise<{ profile: GroupMemberProfile; totalDonated: bigint }[]> =>
      Promise.resolve([]),
    listTopByStreak: (): Promise<GroupMemberProfile[]> => Promise.resolve([]),
  };

  const txRepo = {
    create: (data: {
      userJid: string;
      amount: number | bigint;
      type: string;
      note?: string;
    }): Promise<Record<string, never>> => {
      ledger.push({
        userJid: data.userJid,
        amount: BigInt(data.amount),
        type: data.type,
        note: data.note,
      });
      return Promise.resolve({});
    },
    listByProfile: (): Promise<never[]> => Promise.resolve([]),
  };

  const db = {
    groupMemberProfile: { findMany: async () => [...profiles.values()] },
    $transaction: async <T>(fn: (tx: never) => Promise<T>): Promise<T> =>
      fn({
        groupMemberProfile: {
          findUniqueOrThrow: (args: { where: { id: string } }) =>
            Promise.resolve({ ...findById(args.where.id) }),
          findMany: (args: { where: { groupJid: string } }) =>
            profileRepo.listAllByGroup(args.where.groupJid),
          update: (args: { where: { id: string }; data: Record<string, unknown> }) => {
            const p = findById(args.where.id);
            return Promise.resolve(applyUpdate(p, args.data));
          },
          updateMany: (args: {
            where: {
              id?: string;
              moneyBalance?: { gte?: bigint };
              bankBalance?: { gte?: bigint };
            };
            data: Record<string, unknown>;
          }) => {
            if (!args.where.id) return Promise.resolve({ count: 0 });
            const p = findById(args.where.id);
            if (
              args.where.moneyBalance?.gte !== undefined &&
              p.moneyBalance < args.where.moneyBalance.gte
            ) {
              return Promise.resolve({ count: 0 });
            }
            if (
              args.where.bankBalance?.gte !== undefined &&
              p.bankBalance < args.where.bankBalance.gte
            ) {
              return Promise.resolve({ count: 0 });
            }
            applyUpdate(p, args.data);
            return Promise.resolve({ count: 1 });
          },
        },
        tenantGroup: {
          findUnique: () => Promise.resolve({ ...tenant }),
          update: (args: { data: Record<string, unknown> }) => {
            const nextTreasury = args.data.treasuryBalance;
            if (typeof nextTreasury === "bigint") {
              tenant = { ...tenant, treasuryBalance: nextTreasury };
            } else if (nextTreasury && typeof nextTreasury === "object") {
              const op = nextTreasury as { decrement?: bigint; increment?: bigint };
              if (op.decrement !== undefined) {
                tenant = { ...tenant, treasuryBalance: tenant.treasuryBalance - op.decrement };
              }
              if (op.increment !== undefined) {
                tenant = { ...tenant, treasuryBalance: tenant.treasuryBalance + op.increment };
              }
            }
            if (args.data.groupEventState !== undefined) {
              tenant = {
                ...tenant,
                groupEventState: args.data.groupEventState,
              };
            }
            return Promise.resolve({ ...tenant });
          },
          updateMany: (args: {
            where: { treasuryBalance?: { gte?: bigint } };
            data: Record<string, unknown>;
          }) => {
            if (
              args.where.treasuryBalance?.gte !== undefined &&
              tenant.treasuryBalance < args.where.treasuryBalance.gte
            ) {
              return Promise.resolve({ count: 0 });
            }
            const nextTreasury = args.data.treasuryBalance;
            if (nextTreasury && typeof nextTreasury === "object") {
              const op = nextTreasury as { decrement?: bigint };
              if (op.decrement !== undefined) {
                tenant = { ...tenant, treasuryBalance: tenant.treasuryBalance - op.decrement };
              }
            }
            return Promise.resolve({ count: 1 });
          },
        },
        groupMemberTransaction: {
          createMany: async (args: {
            data: { userJid: string; amount: number | bigint; type: string; note?: string }[];
          }) => {
            for (const row of args.data) {
              await txRepo.create(row);
            }
            return { count: args.data.length };
          },
        },
      } as never),
    tenantGroup: {
      findUnique: () => Promise.resolve({ ...tenant }),
      update: (args: { data: Record<string, unknown> }) => {
        if (args.data.groupEventState !== undefined) {
          tenant = {
            ...tenant,
            groupEventState: args.data.groupEventState,
          };
        }
        return Promise.resolve({ ...tenant });
      },
    },
  };

  return {
    profiles,
    profileRepo,
    txRepo,
    ledger,
    db,
    getTenant: () => tenant,
  };
}
