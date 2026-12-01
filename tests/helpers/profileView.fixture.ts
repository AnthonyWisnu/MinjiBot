import type { GroupMemberProfile } from "@prisma/client";
import { buildMemberProfile } from "./factories";

// ---- Helpers ----
export function makeProfile(overrides: Partial<GroupMemberProfile> = {}): GroupMemberProfile {
  return buildMemberProfile({
    id: "p-1",
    groupJid: "g@g.us",
    userJid: "u@s.whatsapp.net",
    pointsBalance: 500,
    limitBalance: 3,
    reservedLimit: 0,
    experience: 2000,
    totalPointsEarned: 500,
    totalLimitsEarned: 3,
    totalGamesPlayed: 10,
    totalGamesWon: 5,
    currentStreak: 3,
    longestStreak: 7,
    lastDailyClaimAt: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-09-01T00:00:00Z"),
    ...overrides,
  });
}
