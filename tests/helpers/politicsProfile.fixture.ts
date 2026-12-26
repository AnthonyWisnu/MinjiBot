import { type GroupClan, type GroupMemberProfile } from "@prisma/client";
import { createDefaultRpgState, serializeRpgState, type MemberRpgState } from "../../src/services/rpg/rpgState";
import { buildMemberProfile } from "./factories";

export const GROUP_JID = "120363999000151515@g.us";

export const USER_A = "628111111111@s.whatsapp.net";

export const USER_B = "628222222222@s.whatsapp.net";

export const USER_C = "628333333333@s.whatsapp.net";

export const USER_D = "628444444444@s.whatsapp.net";

export function makeProfile(
  userJid: string,
  overrides: Partial<GroupMemberProfile> = {},
  statePatch?: Partial<MemberRpgState>,
): GroupMemberProfile {
  const baseState = createDefaultRpgState();
  const mergedState: MemberRpgState = {
    ...baseState,
    ...statePatch,
    skills: { ...baseState.skills, ...(statePatch?.skills ?? {}) },
    buffs: { ...baseState.buffs, ...(statePatch?.buffs ?? {}) },
    tools: { ...baseState.tools, ...(statePatch?.tools ?? {}) },
    pets: { ...baseState.pets, ...(statePatch?.pets ?? {}) },
    insurances: { ...baseState.insurances, ...(statePatch?.insurances ?? {}) },
  };
  const now = new Date();
  return buildMemberProfile({
    id: `prof-${userJid}`,
    groupJid: GROUP_JID,
    userJid,
    pointsBalance: 200,
    limitBalance: 100,
    reservedLimit: 0,
    moneyBalance: 500_000_000n,
    bankBalance: 100_000_000n,
    level: 15,
    experience: 4_500,
    currentStreak: 3,
    longestStreak: 7,
    lastDailyClaimAt: null,
    lastWeeklyClaimAt: null,
    lastMonthlyClaimAt: null,
    totalPointsEarned: 200,
    totalLimitsEarned: 100,
    totalMoneyEarned: 600_000_000n,
    totalGamesPlayed: 20,
    totalGamesWon: 12,
    messageCount: 150,
    lastActiveAt: now,
    rpgState: serializeRpgState(mergedState),
    createdAt: new Date("2025-01-01T00:00:00Z"),
    updatedAt: now,
    ...overrides,
  });
}

export function makeClan(overrides: Partial<GroupClan> = {}): GroupClan {
  const now = new Date();
  return {
    id: "clan-alpha",
    groupJid: GROUP_JID,
    name: "Alpha Squad",
    slug: "alpha-squad",
    leaderJid: USER_A,
    memberJids: [USER_A, USER_B],
    treasuryBalance: 500_000_000n,
    level: 1,
    warWins: 0,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}
