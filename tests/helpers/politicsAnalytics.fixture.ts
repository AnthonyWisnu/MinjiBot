import { MemberTransactionAsset, MemberTransactionType, type GroupClan, type GroupMemberProfile, type GroupMemberTransaction, type TenantGroup } from "@prisma/client";
import { PoliticsClanAnalyticsService } from "../../src/services/rpg/politicsClanAnalytics.service";
import { parseRpgState } from "../../src/services/rpg/rpgState";
import { GROUP_JID, makeProfile } from "./politicsProfile.fixture";

interface HarnessOptions {
  profiles?: GroupMemberProfile[];
  clans?: GroupClan[];
  treasury?: bigint;
  fixedRandom?: number;
  transactions?: GroupMemberTransaction[];
}

export function createHarness(opts: HarnessOptions = {}) {
  const profileMap = new Map<string, GroupMemberProfile>(
    (opts.profiles ?? []).map((p) => [p.userJid, p]),
  );
  const clanMap = new Map<string, GroupClan>((opts.clans ?? []).map((c) => [c.id, c]));
  const ledger: GroupMemberTransaction[] = [...(opts.transactions ?? [])];
  let treasuryBalance = opts.treasury ?? 20_000_000_000_000n;
  let fixedRandom = opts.fixedRandom ?? 0.5;

  const getOrMake = (userJid: string): GroupMemberProfile => {
    const existing = profileMap.get(userJid);
    if (existing) return existing;
    const created = makeProfile(userJid);
    profileMap.set(userJid, created);
    return created;
  };

  const applyProfileData = (target: GroupMemberProfile, data: Record<string, unknown>): GroupMemberProfile => {
    const next = { ...target };
    const applyBigIntField = (key: "moneyBalance" | "bankBalance" | "totalMoneyEarned") => {
      const val = data[key];
      if (typeof val === "bigint") {
        next[key] = val;
      } else if (val && typeof val === "object") {
        const rec = val as { increment?: bigint; decrement?: bigint };
        if (rec.increment !== undefined) next[key] += rec.increment;
        if (rec.decrement !== undefined) next[key] -= rec.decrement;
      }
    };
    const applyNumField = (key: "experience" | "level" | "pointsBalance" | "limitBalance") => {
      const val = data[key];
      if (typeof val === "number") {
        next[key] = val;
      } else if (val && typeof val === "object") {
        const rec = val as { increment?: number; decrement?: number };
        if (rec.increment !== undefined) next[key] += rec.increment;
        if (rec.decrement !== undefined) next[key] -= rec.decrement;
      }
    };
    applyBigIntField("moneyBalance");
    applyBigIntField("bankBalance");
    applyBigIntField("totalMoneyEarned");
    applyNumField("experience");
    applyNumField("level");
    applyNumField("pointsBalance");
    applyNumField("limitBalance");
    if (data.rpgState !== undefined) {
      next.rpgState = data.rpgState as GroupMemberProfile["rpgState"];
    }
    profileMap.set(next.userJid, next);
    return next;
  };

  const applyClanData = (target: GroupClan, data: Record<string, unknown>): GroupClan => {
    const next = { ...target };
    const tb = data.treasuryBalance;
    if (typeof tb === "bigint") {
      next.treasuryBalance = tb;
    } else if (tb && typeof tb === "object") {
      const rec = tb as { increment?: bigint; decrement?: bigint };
      if (rec.increment !== undefined) next.treasuryBalance += rec.increment;
      if (rec.decrement !== undefined) next.treasuryBalance -= rec.decrement;
    }
    const lvl = data.level;
    if (typeof lvl === "number") next.level = lvl;
    else if (lvl && typeof lvl === "object" && "increment" in lvl) {
      next.level += (lvl as { increment: number }).increment;
    }
    const wins = data.warWins;
    if (typeof wins === "number") next.warWins = wins;
    else if (wins && typeof wins === "object" && "increment" in wins) {
      next.warWins += (wins as { increment: number }).increment;
    }
    clanMap.set(next.id, next);
    return next;
  };

  const profileRepo = {
    findOrCreate: async (_g: string, userJid: string) => getOrMake(userJid),
    findByGroupAndUser: async (_g: string, userJid: string) => profileMap.get(userJid) ?? null,
    listRecentActiveProfiles: async (_g: string, excludeUserJid: string, limit = 10) =>
      Array.from(profileMap.values())
        .filter((p) => p.userJid !== excludeUserJid)
        .slice(0, limit),
    listByGroupAndUsers: async (_g: string, userJids: string[]) =>
      userJids
        .map((j) => profileMap.get(j))
        .filter((p): p is GroupMemberProfile => p !== undefined),
    listTopByWealth: async (_g: string, limit = 10) =>
      Array.from(profileMap.values())
        .sort((a, b) => {
          const diff = b.moneyBalance + b.bankBalance - (a.moneyBalance + a.bankBalance);
          return diff > 0n ? 1 : diff < 0n ? -1 : 0;
        })
        .slice(0, limit),
    listTopByExperience: async (_g: string, limit = 10) =>
      Array.from(profileMap.values())
        .sort((a, b) => b.experience - a.experience)
        .slice(0, limit),
    listTopByLevel: async (_g: string, limit = 10) =>
      Array.from(profileMap.values())
        .sort((a, b) => b.level - a.level || b.experience - a.experience)
        .slice(0, limit),
    listTopByGamesWon: async (_g: string, limit = 10) =>
      Array.from(profileMap.values())
        .filter((p) => p.totalGamesWon > 0)
        .sort((a, b) => b.totalGamesWon - a.totalGamesWon)
        .slice(0, limit),
    listTopByDonated: async (_g: string, limit = 10) =>
      Array.from(profileMap.values())
        .map((p) => ({ profile: p, totalDonated: BigInt(parseRpgState(p.rpgState).totalDonated) }))
        .filter((e) => e.totalDonated > 0n)
        .sort((a, b) => (b.totalDonated > a.totalDonated ? 1 : b.totalDonated < a.totalDonated ? -1 : 0))
        .slice(0, limit),
    listTopByStreak: async (_g: string, limit = 10) =>
      Array.from(profileMap.values())
        .filter((p) => p.longestStreak > 0)
        .sort((a, b) => b.longestStreak - a.longestStreak)
        .slice(0, limit),
    getPositionByWealth: async (_g: string, userJid: string) => {
      const sorted = Array.from(profileMap.values()).sort((a, b) => {
        const diff = b.moneyBalance + b.bankBalance - (a.moneyBalance + a.bankBalance);
        return diff > 0n ? 1 : diff < 0n ? -1 : 0;
      });
      const idx = sorted.findIndex((p) => p.userJid === userJid);
      return idx >= 0 ? idx + 1 : 0;
    },
    getPositionByExperience: async (_g: string, userJid: string) => {
      const sorted = Array.from(profileMap.values()).sort((a, b) => b.experience - a.experience);
      const idx = sorted.findIndex((p) => p.userJid === userJid);
      return idx >= 0 ? idx + 1 : 0;
    },
    getPositionByLevel: async (_g: string, userJid: string) => {
      const sorted = Array.from(profileMap.values()).sort((a, b) => b.level - a.level);
      const idx = sorted.findIndex((p) => p.userJid === userJid);
      return idx >= 0 ? idx + 1 : 0;
    },
  };

  const txRepo = {
    create: async (data: {
      profileId: string;
      groupJid: string;
      userJid: string;
      actorJid?: string;
      targetUserJid?: string;
      asset: MemberTransactionAsset;
      type: MemberTransactionType;
      amount: number | bigint;
      balanceBefore?: number | bigint;
      balanceAfter?: number | bigint;
      correlationId?: string;
      note?: string;
    }) => {
      const row: GroupMemberTransaction = {
        id: `tx-${String(ledger.length + 1)}`,
        profileId: data.profileId,
        groupJid: data.groupJid,
        userJid: data.userJid,
        actorJid: data.actorJid ?? null,
        targetUserJid: data.targetUserJid ?? null,
        asset: data.asset,
        type: data.type,
        amount: BigInt(data.amount),
        balanceBefore: data.balanceBefore !== undefined ? BigInt(data.balanceBefore) : null,
        balanceAfter: data.balanceAfter !== undefined ? BigInt(data.balanceAfter) : null,
        feature: null,
        correlationId: data.correlationId ?? null,
        idempotencyKey: null,
        metadata: null,
        note: data.note ?? null,
        createdAt: new Date(),
      };
      ledger.unshift(row);
      return row;
    },
    listByProfile: async (profileId: string, limit = 20) =>
      ledger.filter((t) => t.profileId === profileId).slice(0, limit),
  };

  const clanRepo = {
    findBySlug: async (_g: string, slug: string) =>
      Array.from(clanMap.values()).find((c) => c.slug === slug) ?? null,
    listByGroup: async () => Array.from(clanMap.values()),
    findByMember: async (_g: string, userJid: string) =>
      Array.from(clanMap.values()).find(
        (c) => Array.isArray(c.memberJids) && c.memberJids.includes(userJid),
      ) ?? null,
    update: async (
      id: string,
      data: {
        leaderJid?: string;
        memberJids?: string[];
        treasuryBalance?: bigint | { increment?: bigint; decrement?: bigint };
        level?: number | { increment: number };
        warWins?: number | { increment: number };
      },
    ) => {
      const current = clanMap.get(id);
      if (!current) throw new Error("Clan not found");
      return applyClanData(current, data as Record<string, unknown>);
    },
  };

  const prestigeService = {
    listTopPrestige: async (_g: string, limit = 10) =>
      Array.from(profileMap.values())
        .map((p) => ({
          userJid: p.userJid,
          prestige: parseRpgState(p.rpgState).prestige,
          level: p.level,
          netCash: p.moneyBalance + p.bankBalance,
        }))
        .filter((e) => e.prestige > 0)
        .sort((a, b) => b.prestige - a.prestige || b.level - a.level)
        .slice(0, limit),
  };

  const makeTenant = (): TenantGroup =>
    ({
      id: "tenant-1",
      groupJid: GROUP_JID,
      tenantCode: "GRP-15",
      treasuryBalance,
    }) as TenantGroup;

  const db = {
    tenantGroup: {
      findUnique: async () => makeTenant(),
    },
    $transaction: async <T>(fn: (tx: never) => Promise<T>): Promise<T> => {
      const tx = {
        groupMemberProfile: {
          updateMany: async (args: {
            where: Record<string, unknown>;
            data: Record<string, unknown>;
          }) => {
            const target = Array.from(profileMap.values()).find((p) => p.id === args.where.id);
            if (!target) return { count: 0 };
            const mbFilter = args.where.moneyBalance as { gte?: bigint } | undefined;
            if (mbFilter?.gte !== undefined && target.moneyBalance < mbFilter.gte) {
              return { count: 0 };
            }
            applyProfileData(target, args.data);
            return { count: 1 };
          },
          findUniqueOrThrow: async (args: { where: Record<string, unknown> }) => {
            const target = Array.from(profileMap.values()).find((p) => p.id === args.where.id);
            if (!target) throw new Error("Profile not found");
            return target;
          },
          update: async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
            const target = Array.from(profileMap.values()).find((p) => p.id === args.where.id);
            if (!target) throw new Error("Profile not found");
            return applyProfileData(target, args.data);
          },
        },
        tenantGroup: {
          findUnique: async () => makeTenant(),
          update: async (args: { data: Record<string, unknown> }) => {
            const tb = args.data.treasuryBalance as { increment?: bigint; decrement?: bigint } | undefined;
            if (tb?.increment !== undefined) treasuryBalance += tb.increment;
            if (tb?.decrement !== undefined) treasuryBalance -= tb.decrement;
            return makeTenant();
          },
          updateMany: async (args: {
            where: Record<string, unknown>;
            data: Record<string, unknown>;
          }) => {
            const tbWhere = args.where.treasuryBalance as { gte?: bigint } | undefined;
            if (tbWhere?.gte !== undefined && treasuryBalance < tbWhere.gte) {
              return { count: 0 };
            }
            const tbData = args.data.treasuryBalance as { increment?: bigint; decrement?: bigint } | undefined;
            if (tbData?.increment !== undefined) treasuryBalance += tbData.increment;
            if (tbData?.decrement !== undefined) treasuryBalance -= tbData.decrement;
            return { count: 1 };
          },
        },
        groupClan: {
          updateMany: async (args: {
            where: Record<string, unknown>;
            data: Record<string, unknown>;
          }) => {
            const target = clanMap.get(String(args.where.id));
            if (!target) return { count: 0 };
            const tbWhere = args.where.treasuryBalance as { gte?: bigint } | undefined;
            if (tbWhere?.gte !== undefined && target.treasuryBalance < tbWhere.gte) {
              return { count: 0 };
            }
            if (typeof args.where.level === "number" && target.level !== args.where.level) {
              return { count: 0 };
            }
            applyClanData(target, args.data);
            return { count: 1 };
          },
          findUniqueOrThrow: async (args: { where: { id: string } }) => {
            const target = clanMap.get(args.where.id);
            if (!target) throw new Error("Clan not found");
            return target;
          },
        },
      };
      return fn(tx as never);
    },
  };

  const service = new PoliticsClanAnalyticsService(
    profileRepo,
    txRepo,
    clanRepo,
    prestigeService,
    {
      intBetween: (min: number, max: number) => Math.round(min + (max - min) * fixedRandom),
      chance: (probability: number) => fixedRandom < probability,
    },
    db,
  );

  return {
    service,
    profileMap,
    clanMap,
    ledger,
    getTreasury: () => treasuryBalance,
    setRandom: (v: number) => {
      fixedRandom = v;
    },
  };
}
