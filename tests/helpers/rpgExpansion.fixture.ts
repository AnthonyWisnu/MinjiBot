import type { GroupMemberProfile, GroupRedeemCode } from "@prisma/client";
import { CryptoMarketService } from "../../src/services/rpg/cryptoMarket.service";
import { RpgExpansionService } from "../../src/services/rpg/rpgExpansion.service";

export function createInMemoryHarness(initialProfiles: Partial<GroupMemberProfile>[] = []) {
  const profiles = new Map<string, GroupMemberProfile>();
  const redeemCodes = new Map<string, GroupRedeemCode>();
  let idSeq = 1;

  for (const partial of initialProfiles) {
    const groupJid = partial.groupJid ?? "120363@g.us";
    const userJid = partial.userJid ?? "628111@s.whatsapp.net";
    const id = partial.id ?? `prof_${String(idSeq++)}`;
    profiles.set(id, {
      id,
      groupJid,
      userJid,
      displayName: partial.displayName ?? null,
      pointsBalance: partial.pointsBalance ?? 0,
      limitBalance: partial.limitBalance ?? 100,
      reservedLimit: partial.reservedLimit ?? 0,
      experience: partial.experience ?? 0,
      moneyBalance: partial.moneyBalance ?? 500_000_000n,
      bankBalance: partial.bankBalance ?? 0n,
      totalMoneyEarned: partial.totalMoneyEarned ?? 500_000_000n,
      level: partial.level ?? 1,
      totalPointsEarned: partial.totalPointsEarned ?? 0,
      totalLimitsEarned: partial.totalLimitsEarned ?? 100,
      totalGamesPlayed: partial.totalGamesPlayed ?? 0,
      totalGamesWon: partial.totalGamesWon ?? 0,
      currentStreak: partial.currentStreak ?? 0,
      longestStreak: partial.longestStreak ?? 0,
      lastDailyClaimAt: partial.lastDailyClaimAt ?? null,
      lastWeeklyClaimAt: partial.lastWeeklyClaimAt ?? null,
      lastMonthlyClaimAt: partial.lastMonthlyClaimAt ?? null,
      rpgState: partial.rpgState ?? null,
      partnerJid: partial.partnerJid ?? null,
      partnerSince: partial.partnerSince ?? null,
      messageCount: partial.messageCount ?? 0,
      lastActiveAt: partial.lastActiveAt ?? new Date(),
      createdAt: new Date("1969-12-01T00:00:00Z"),
      updatedAt: new Date(),
    });
  }

  const findOrCreate = async (groupJid: string, userJid: string): Promise<GroupMemberProfile> => {
    for (const p of profiles.values()) {
      if (p.groupJid === groupJid && p.userJid === userJid) {
        return p;
      }
    }
    const id = `prof_${String(idSeq++)}`;
    const created: GroupMemberProfile = {
      id,
      groupJid,
      userJid,
      displayName: null,
      pointsBalance: 0,
      limitBalance: 100,
      reservedLimit: 0,
      experience: 0,
      moneyBalance: 500_000_000n,
      bankBalance: 0n,
      totalMoneyEarned: 500_000_000n,
      level: 1,
      totalPointsEarned: 0,
      totalLimitsEarned: 100,
      totalGamesPlayed: 0,
      totalGamesWon: 0,
      currentStreak: 0,
      longestStreak: 0,
      lastDailyClaimAt: null,
      lastWeeklyClaimAt: null,
      lastMonthlyClaimAt: null,
      rpgState: null,
      partnerJid: null,
      partnerSince: null,
      messageCount: 0,
      lastActiveAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    profiles.set(id, created);
    return Promise.resolve(created);
  };

  const applyProfileData = (target: GroupMemberProfile, data: Record<string, unknown>) => {
    const next = { ...target };
    const applyBigInt = (key: "moneyBalance" | "bankBalance" | "totalMoneyEarned") => {
      const val = data[key] as { increment?: bigint; decrement?: bigint } | bigint | undefined;
      if (typeof val === "bigint") {
        next[key] = val;
      } else if (val && typeof val === "object") {
        if (val.increment !== undefined) next[key] = next[key] + val.increment;
        if (val.decrement !== undefined) next[key] = next[key] - val.decrement;
      }
    };
    const applyNum = (
      key: "limitBalance" | "totalLimitsEarned" | "experience" | "pointsBalance" | "totalPointsEarned",
    ) => {
      const val = data[key] as { increment?: number; decrement?: number } | number | undefined;
      if (typeof val === "number") {
        next[key] = val;
      } else if (val && typeof val === "object") {
        if (val.increment !== undefined) next[key] = next[key] + val.increment;
        if (val.decrement !== undefined) next[key] = next[key] - val.decrement;
      }
    };
    applyBigInt("moneyBalance");
    applyBigInt("bankBalance");
    applyBigInt("totalMoneyEarned");
    applyNum("limitBalance");
    applyNum("totalLimitsEarned");
    applyNum("experience");
    applyNum("pointsBalance");
    applyNum("totalPointsEarned");
    if ("rpgState" in data) {
      next.rpgState = data.rpgState as GroupMemberProfile["rpgState"];
    }
    profiles.set(next.id, next);
    return next;
  };

  let treasuryBalance = 0n;
  const tx = {
    tenantGroup: {
      findUnique: () => Promise.resolve({ excludedFromGlobal: false, treasuryBalance }),
      update: ({ data }: { data: { treasuryBalance: bigint } }) => {
        treasuryBalance = data.treasuryBalance;
        return Promise.resolve({ treasuryBalance });
      },
    },
    groupMemberProfile: {
      updateMany: async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const id = args.where.id as string;
        const found = profiles.get(id);
        if (!found) return Promise.resolve({ count: 0 });
        const moneyCond = args.where.moneyBalance as { gte?: bigint } | undefined;
        if (moneyCond?.gte !== undefined && found.moneyBalance < moneyCond.gte) {
          return Promise.resolve({ count: 0 });
        }
        applyProfileData(found, args.data);
        return Promise.resolve({ count: 1 });
      },
      findUniqueOrThrow: async (args: { where: Record<string, unknown> }) => {
        const found = profiles.get(args.where.id as string);
        if (!found) throw new Error("Profile not found");
        return Promise.resolve(found);
      },
      update: async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const found = profiles.get(args.where.id as string);
        if (!found) throw new Error("Profile not found");
        return Promise.resolve(applyProfileData(found, args.data));
      },
    },
  };

  const redeemRepo = {
    findByGroupAndCode: async (groupJid: string, code: string) => {
      return Promise.resolve(redeemCodes.get(`${groupJid}:${code.toUpperCase()}`) ?? null);
    },
    listByGroup: async (groupJid: string) => {
      return Promise.resolve(Array.from(redeemCodes.values()).filter((r) => r.groupJid === groupJid));
    },
    create: async (data: {
      groupJid: string;
      code: string;
      rewardLimit: number;
      rewardMoney: bigint;
      rewardPoints?: number;
      nonGlobalEvent?: boolean;
      maxClaims: number;
      createdBy: string;
      expiresAt?: Date | null;
    }) => {
      const rec: GroupRedeemCode = {
        id: `rc_${String(idSeq++)}`,
        groupJid: data.groupJid,
        code: data.code.toUpperCase(),
        rewardLimit: data.rewardLimit,
        rewardMoney: data.rewardMoney,
        rewardPoints: data.rewardPoints ?? 0,
        nonGlobalEvent: data.nonGlobalEvent ?? false,
        maxClaims: data.maxClaims,
        claimedByJids: [],
        createdBy: data.createdBy,
        expiresAt: data.expiresAt ?? null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      redeemCodes.set(`${rec.groupJid}:${rec.code}`, rec);
      return Promise.resolve(rec);
    },
    updateClaimedBy: async (id: string, claimedByJids: string[]) => {
      for (const [k, rec] of redeemCodes.entries()) {
        if (rec.id === id) {
          const next = { ...rec, claimedByJids };
          redeemCodes.set(k, next);
          return Promise.resolve(next);
        }
      }
      throw new Error("Redeem code not found");
    },
  };

  const crypto = new CryptoMarketService({ findOrCreate }, { create: () => Promise.resolve({}) }, {
      $transaction: async <T,>(fn: (arg: typeof tx) => Promise<T>) => fn(tx),
    });
  const service = new RpgExpansionService(
    { findOrCreate },
    { create: () => Promise.resolve({}) },
    redeemRepo,
    crypto,
    { $transaction: async <T,>(fn: (arg: typeof tx) => Promise<T>) => fn(tx) },
  );

  return { service, crypto, profiles, redeemCodes };
}
