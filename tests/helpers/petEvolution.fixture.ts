import type { GroupMemberProfile } from "@prisma/client";
import { createDefaultRpgState, serializeRpgState } from "../../src/services/rpg/rpgState";
import { buildMemberProfile } from "./factories";

export const GROUP_JID = "120363297786956380@g.us";

export const USER_A = "628111000111@s.whatsapp.net";

export const USER_B = "628222000222@s.whatsapp.net";

export function makeHarness(seeds: { userJid: string; level?: number; money?: bigint; state?: ReturnType<typeof createDefaultRpgState> }[]) {
  const profiles = new Map<string, GroupMemberProfile>();
  for (const s of seeds) {
    const now = new Date("2026-11-28T10:00:00.000Z");
    profiles.set(s.userJid, buildMemberProfile({
      id: `id-${s.userJid}`,
      groupJid: GROUP_JID,
      userJid: s.userJid,
      pointsBalance: 100,
      limitBalance: 100,
      reservedLimit: 0,
      experience: 1_000,
      level: s.level ?? 10,
      moneyBalance: s.money ?? 50_000_000n,
      bankBalance: 0n,
      totalMoneyEarned: s.money ?? 50_000_000n,
      totalPointsEarned: 100,
      totalLimitsEarned: 100,
      currentStreak: 1,
      longestStreak: 1,
      lastDailyClaimAt: null,
      lastWeeklyClaimAt: null,
      lastMonthlyClaimAt: null,
      rpgState: serializeRpgState(s.state ?? createDefaultRpgState()) as never,
      messageCount: 1,
      lastActiveAt: now,
      createdAt: now,
      updatedAt: now,
    }));
  }

  const profileRepo = {
    findOrCreate: async (_g: string, userJid: string) => {
      const existing = profiles.get(userJid);
      if (existing) return existing;
      throw new Error(`Profile not seeded for ${userJid}`);
    },
  };
  const txRepo = { create: async () => ({}) };
  const db = {
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      const tx = {
        groupMemberProfile: {
          update: async (args: { where: { id: string }; data: Record<string, unknown> }) => {
            const found = [...profiles.values()].find((p) => p.id === args.where.id);
            if (!found) throw new Error("Not found");
            const data = args.data as {
              moneyBalance?: { increment?: bigint; decrement?: bigint };
              totalMoneyEarned?: { increment?: bigint };
              experience?: { increment?: number };
              rpgState?: unknown;
            };
            if (data.moneyBalance?.increment) found.moneyBalance += data.moneyBalance.increment;
            if (data.moneyBalance?.decrement) found.moneyBalance -= data.moneyBalance.decrement;
            if (data.totalMoneyEarned?.increment) {
              found.totalMoneyEarned += data.totalMoneyEarned.increment;
            }
            if (data.experience?.increment) found.experience += data.experience.increment;
            if (data.rpgState !== undefined) found.rpgState = data.rpgState as never;
            return found;
          },
          updateMany: async (args: {
            where: { id: string; moneyBalance?: { gte?: bigint } };
            data: {
              moneyBalance?: { decrement?: bigint };
              experience?: { increment?: number };
              rpgState?: unknown;
            };
          }) => {
            const found = [...profiles.values()].find((p) => p.id === args.where.id);
            if (!found) return { count: 0 };
            if (args.where.moneyBalance?.gte && found.moneyBalance < args.where.moneyBalance.gte) {
              return { count: 0 };
            }
            if (args.data.moneyBalance?.decrement) {
              found.moneyBalance -= args.data.moneyBalance.decrement;
            }
            if (args.data.experience?.increment) found.experience += args.data.experience.increment;
            if (args.data.rpgState !== undefined) found.rpgState = args.data.rpgState as never;
            return { count: 1 };
          },
          findUniqueOrThrow: async (args: { where: { id: string } }) => {
            const found = [...profiles.values()].find((p) => p.id === args.where.id);
            if (!found) throw new Error("Not found");
            return found;
          },
        },
      };
      return fn(tx);
    },
  };

  return { profiles, profileRepo, txRepo, db };
}
