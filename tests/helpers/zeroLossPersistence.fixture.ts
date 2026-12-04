import { MemberTransactionAsset, MemberTransactionType, type GroupClan, type GroupMemberProfile, type TenantGroup } from "@prisma/client";
import { createDefaultRpgState, serializeRpgState } from "../../src/services/rpg/rpgState";
import { buildMemberProfile, buildTenantGroup } from "./factories";

export const GROUP_JID = "120363888777666555@g.us";

export const USER_A = "628222200001@s.whatsapp.net";

export const USER_B = "628222200002@s.whatsapp.net";

export const USER_C = "628222200003@s.whatsapp.net";

export function createZeroLossHarness() {
  const profiles = new Map<string, GroupMemberProfile>();
  const clans = new Map<string, GroupClan>();
  const idempotencyKeys = new Set<string>();
  const ledger: {
    asset: MemberTransactionAsset;
    type: MemberTransactionType;
    amount: bigint;
    idempotencyKey?: string;
    note?: string;
  }[] = [];

  let tenant: TenantGroup = buildTenantGroup({
    groupJid: GROUP_JID,
    treasuryBalance: 5_000_000_000n,
    groupEventState: null,
  });

  const seedProfile = (
    userJid: string,
    overrides: Partial<GroupMemberProfile> = {},
  ): GroupMemberProfile => {
    const p = buildMemberProfile({
      id: `prof-${userJid}`,
      groupJid: GROUP_JID,
      userJid,
      level: 250,
      messageCount: 50,
      createdAt: new Date("1969-12-01T00:00:00Z"),
      experience: 5_000,
      pointsBalance: 500,
      moneyBalance: 100_000_000n,
      bankBalance: 0n,
      totalMoneyEarned: 100_000_000n,
      rpgState: serializeRpgState(createDefaultRpgState()),
      ...overrides,
    });
    profiles.set(userJid, p);
    return p;
  };

  const applyProfileData = (
    target: GroupMemberProfile,
    data: Record<string, unknown>,
  ): GroupMemberProfile => {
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
    profiles.set(next.userJid, next);
    return next;
  };

  const tenantGroupMock = {
    findUnique: (args: { where: { groupJid: string } }) =>
      Promise.resolve(args.where.groupJid === GROUP_JID ? { ...tenant } : null),
    findMany: () =>
      Promise.resolve(
        tenant.groupEventState !== null
          ? [{ groupJid: tenant.groupJid, groupEventState: tenant.groupEventState }]
          : [],
      ),
    update: (args: { where: { groupJid: string }; data: Record<string, unknown> }) => {
      if (args.where.groupJid !== GROUP_JID) {
        return Promise.reject(new Error("Tenant not found"));
      }
      const next = { ...tenant };
      if ("groupEventState" in args.data) {
        next.groupEventState = args.data.groupEventState as TenantGroup["groupEventState"];
      }
      tenant = next;
      return Promise.resolve({ ...tenant });
    },
  };

  const tx = {
    groupMemberProfile: {
      update: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const found = Array.from(profiles.values()).find((p) => p.id === args.where.id);
        if (!found) return Promise.reject(new Error("Profile not found"));
        return Promise.resolve(applyProfileData(found, args.data));
      },
      updateMany: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const found = Array.from(profiles.values()).find((p) => p.id === args.where.id);
        if (!found) return Promise.resolve({ count: 0 });
        const moneyCond = args.where.moneyBalance as { gte?: bigint } | undefined;
        if (moneyCond?.gte !== undefined && found.moneyBalance < moneyCond.gte) {
          return Promise.resolve({ count: 0 });
        }
        const ptsCond = args.where.pointsBalance as { gte?: number } | undefined;
        if (ptsCond?.gte !== undefined && found.pointsBalance < ptsCond.gte) {
          return Promise.resolve({ count: 0 });
        }
        applyProfileData(found, args.data);
        return Promise.resolve({ count: 1 });
      },
      findUniqueOrThrow: (args: { where: Record<string, unknown> }) => {
        const found = Array.from(profiles.values()).find((p) => p.id === args.where.id);
        if (!found) return Promise.reject(new Error("Profile not found"));
        return Promise.resolve(found);
      },
    },
    tenantGroup: tenantGroupMock,
  };

  const db = {
    $transaction: <T>(fn: (txArg: typeof tx) => Promise<T>): Promise<T> => fn(tx),
    tenantGroup: tenantGroupMock,
  };

  const profileRepo = {
    findOrCreate: (groupJid: string, userJid: string) => {
      const existing = profiles.get(userJid);
      if (existing) return Promise.resolve(existing);
      return Promise.resolve(seedProfile(userJid, { groupJid }));
    },
    findByGroupAndUser: (_g: string, u: string) => Promise.resolve(profiles.get(u) ?? null),
    listRecentActiveProfiles: (_g: string, exclude: string, limit = 10) =>
      Promise.resolve(
        Array.from(profiles.values())
          .filter((p) => p.userJid !== exclude)
          .slice(0, limit),
      ),
    listByGroupAndUsers: (_g: string, users: string[]) =>
      Promise.resolve(Array.from(profiles.values()).filter((p) => users.includes(p.userJid))),
    listTopByWealth: () => Promise.resolve(Array.from(profiles.values())),
    listTopByExperience: () => Promise.resolve(Array.from(profiles.values())),
    listTopByLevel: () => Promise.resolve(Array.from(profiles.values())),
    listTopByGamesWon: () => Promise.resolve(Array.from(profiles.values())),
    listTopByDonated: () => Promise.resolve([]),
    listTopByStreak: () => Promise.resolve(Array.from(profiles.values())),
    getPositionByWealth: () => Promise.resolve(1),
    getPositionByExperience: () => Promise.resolve(1),
    getPositionByLevel: () => Promise.resolve(1),
  };

  const txRepo = {
    create: (data: {
      asset: MemberTransactionAsset;
      type: MemberTransactionType;
      amount: number | bigint;
      idempotencyKey?: string;
      note?: string;
    }) => {
      if (data.idempotencyKey) {
        idempotencyKeys.add(data.idempotencyKey);
      }
      ledger.push({
        asset: data.asset,
        type: data.type,
        amount: typeof data.amount === "bigint" ? data.amount : BigInt(data.amount),
        idempotencyKey: data.idempotencyKey,
        note: data.note,
      });
      return Promise.resolve({});
    },
    findByIdempotencyKey: (key: string) =>
      Promise.resolve(idempotencyKeys.has(key) ? { idempotencyKey: key } : null),
    listByProfile: () => Promise.resolve([]),
  };

  const clanRepo = {
    findBySlug: (_g: string, slug: string) =>
      Promise.resolve(Array.from(clans.values()).find((c) => c.slug === slug) ?? null),
    listByGroup: () => Promise.resolve(Array.from(clans.values())),
    countByGroup: () => Promise.resolve(clans.size),
    findByMember: (_g: string, u: string) =>
      Promise.resolve(
        Array.from(clans.values()).find(
          (c) => Array.isArray(c.memberJids) && c.memberJids.includes(u),
        ) ?? null,
      ),
    create: (data: {
      groupJid: string;
      name: string;
      slug: string;
      leaderJid: string;
      memberJids: string[];
    }) => {
      const c: GroupClan = {
        id: `clan-${data.slug}`,
        groupJid: data.groupJid,
        name: data.name,
        slug: data.slug,
        leaderJid: data.leaderJid,
        memberJids: data.memberJids,
        treasuryBalance: 50_000_000n,
        level: 1,
        warWins: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      clans.set(c.id, c);
      return Promise.resolve(c);
    },
    update: (
      id: string,
      data: {
        leaderJid?: string;
        memberJids?: string[];
        treasuryBalance?: bigint | { increment?: bigint; decrement?: bigint };
        level?: number | { increment: number };
        warWins?: number | { increment: number };
      },
    ) => {
      const existing = clans.get(id);
      if (!existing) return Promise.reject(new Error("Clan not found"));
      const next = { ...existing };
      if (data.leaderJid !== undefined) next.leaderJid = data.leaderJid;
      if (data.memberJids !== undefined) next.memberJids = data.memberJids;
      if (typeof data.treasuryBalance === "bigint") next.treasuryBalance = data.treasuryBalance;
      else if (data.treasuryBalance) {
        if (data.treasuryBalance.increment !== undefined) {
          next.treasuryBalance += data.treasuryBalance.increment;
        }
        if (data.treasuryBalance.decrement !== undefined) {
          next.treasuryBalance -= data.treasuryBalance.decrement;
        }
      }
      if (typeof data.warWins === "number") next.warWins = data.warWins;
      else if (data.warWins) next.warWins += data.warWins.increment;
      clans.set(id, next);
      return Promise.resolve(next);
    },
    deleteById: (id: string) => {
      clans.delete(id);
      return Promise.resolve();
    },
  };

  const deterministicRandom = {
    intBetween: (min: number, _max: number) => min,
    chance: () => true,
  };

  return {
    profiles,
    clans,
    ledger,
    seedProfile,
    getTenant: () => tenant,
    tenantGroupMock,
    db,
    profileRepo,
    txRepo,
    clanRepo,
    deterministicRandom,
  };
}
