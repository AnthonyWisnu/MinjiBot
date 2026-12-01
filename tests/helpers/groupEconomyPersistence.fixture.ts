import { MemberTransactionAsset, MemberTransactionType, type GroupClan, type GroupMemberProfile, type TenantGroup } from "@prisma/client";
import { createDefaultRpgState, serializeRpgState, type MemberRpgState } from "../../src/services/rpg/rpgState";
import { buildMemberProfile, buildTenantGroup } from "./factories";

export const GROUP_JID = "120363999000999999@g.us";

export const USER_A = "628111100001@s.whatsapp.net";

export const USER_B = "628111100002@s.whatsapp.net";

export const USER_C = "628111100003@s.whatsapp.net";

export function createSharedPersistenceHarness() {
  const profiles = new Map<string, GroupMemberProfile>();
  const clans: GroupClan[] = [];
  const ledger: {
    asset: MemberTransactionAsset;
    type: MemberTransactionType;
    amount: bigint;
  }[] = [];

  let globalSeasonState: {
    id: string;
    startedAt: Date;
    globalEventState: unknown;
  } = {
    id: "global",
    startedAt: new Date("2026-11-01T00:00:00Z"),
    globalEventState: null,
  };

  let tenant: TenantGroup = buildTenantGroup({
    groupJid: GROUP_JID,
    treasuryBalance: 20_000_000_000_000n,
    worldBossState: null,
    groupEventState: null,
  });

  const seedProfile = (
    userJid: string,
    overrides: Partial<GroupMemberProfile> = {},
    statePatch?: Partial<MemberRpgState>,
  ): GroupMemberProfile => {
    const base = createDefaultRpgState();
    const merged: MemberRpgState = {
      ...base,
      ...statePatch,
      pets: { ...base.pets, ...(statePatch?.pets ?? {}) },
      items: { ...base.items, ...(statePatch?.items ?? {}) },
      skills: { ...base.skills, ...(statePatch?.skills ?? {}) },
      buffs: { ...base.buffs, ...(statePatch?.buffs ?? {}) },
      insurances: { ...base.insurances, ...(statePatch?.insurances ?? {}) },
    };
    const p = buildMemberProfile({
      id: `prof-${userJid}`,
      groupJid: GROUP_JID,
      userJid,
      level: 20,
      createdAt: new Date("1969-12-01T00:00:00Z"),
      experience: 12_000,
      moneyBalance: 500_000_000n,
      bankBalance: 100_000_000n,
      totalMoneyEarned: 600_000_000n,
      rpgState: serializeRpgState(merged),
      ...overrides,
    });
    profiles.set(userJid, p);
    return p;
  };

  const findOrCreate = (groupJid: string, userJid: string): Promise<GroupMemberProfile> => {
    const existing = profiles.get(userJid);
    if (existing) return Promise.resolve(existing);
    return Promise.resolve(seedProfile(userJid, { groupJid }));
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
    update: (args: { where: { groupJid: string }; data: Record<string, unknown> }) => {
      if (args.where.groupJid !== GROUP_JID) {
        return Promise.reject(new Error("Tenant not found"));
      }
      const next = { ...tenant };
      const tb = args.data.treasuryBalance as
        | { increment?: bigint; decrement?: bigint }
        | bigint
        | undefined;
      if (typeof tb === "bigint") next.treasuryBalance = tb;
      else if (tb && typeof tb === "object") {
        if (tb.increment !== undefined) next.treasuryBalance = next.treasuryBalance + tb.increment;
        if (tb.decrement !== undefined) next.treasuryBalance = next.treasuryBalance - tb.decrement;
      }
      if ("worldBossState" in args.data) {
        next.worldBossState = args.data.worldBossState as TenantGroup["worldBossState"];
      }
      if ("groupEventState" in args.data) {
        next.groupEventState = args.data.groupEventState as TenantGroup["groupEventState"];
      }
      tenant = next;
      return Promise.resolve({ ...tenant });
    },
    updateMany: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
      const cond = args.where.treasuryBalance as { gte?: bigint } | undefined;
      if (cond?.gte !== undefined && tenant.treasuryBalance < cond.gte) {
        return Promise.resolve({ count: 0 });
      }
      const tb = args.data.treasuryBalance as { decrement?: bigint } | undefined;
      if (tb?.decrement !== undefined) {
        tenant = { ...tenant, treasuryBalance: tenant.treasuryBalance - tb.decrement };
      }
      return Promise.resolve({ count: 1 });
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

  const seasonStateMock = {
    findUnique: () => Promise.resolve({ ...globalSeasonState }),
    upsert: (args: {
      create: { id: string; startedAt: Date; globalEventState?: unknown };
      update: { globalEventState?: unknown };
    }) => {
      globalSeasonState = {
        ...globalSeasonState,
        globalEventState: args.update.globalEventState ?? args.create.globalEventState ?? null,
      };
      return Promise.resolve({ ...globalSeasonState });
    },
  };

  const db = {
    $transaction: <T>(fn: (txArg: typeof tx) => Promise<T>): Promise<T> => fn(tx),
    tenantGroup: tenantGroupMock,
    seasonState: seasonStateMock,
  };

  const profileRepo = {
    findOrCreate,
    findByGroupAndUser: (_g: string, u: string) => Promise.resolve(profiles.get(u) ?? null),
    findActiveByUser: (u: string) => {
      const p = profiles.get(u);
      return Promise.resolve(p ? [p] : []);
    },
    listAllByGroup: () => Promise.resolve(Array.from(profiles.values())),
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
    }) => {
      ledger.push({
        asset: data.asset,
        type: data.type,
        amount: typeof data.amount === "bigint" ? data.amount : BigInt(data.amount),
      });
      return Promise.resolve({});
    },
    findByIdempotencyKey: () => Promise.resolve(null),
    listByProfile: () => Promise.resolve([]),
    listMoneyTransactionsSince: () =>
      Promise.resolve(
        ledger.filter(
          (l) => l.asset === MemberTransactionAsset.MONEY || l.asset === MemberTransactionAsset.BANK,
        ),
      ),
  };

  const clanRepo = {
    findBySlug: () => Promise.resolve(null),
    listByGroup: () => Promise.resolve([...clans]),
    findByMember: () => Promise.resolve(null),
    update: () => Promise.reject(new Error("Unused")),
  };

  const tenantRepo = {
    findByGroupJid: () => Promise.resolve({ ...tenant }),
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
    getGlobalSeasonState: () => globalSeasonState,
    db,
    profileRepo,
    txRepo,
    clanRepo,
    tenantRepo,
    deterministicRandom,
  };
}
