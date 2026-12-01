import type { MemberRank } from "../../member/rank.service";

export interface RankSalarySpec {
  money: bigint;
  limit: number;
  xp: number;
}

export const RANK_SALARY_TABLE: Record<MemberRank, RankSalarySpec> = {
  Warrior: { money: 30_000n, limit: 0, xp: 60 },
  Elite: { money: 60_000n, limit: 0, xp: 90 },
  Master: { money: 110_000n, limit: 1, xp: 120 },
  Grandmaster: { money: 180_000n, limit: 1, xp: 160 },
  Epic: { money: 280_000n, limit: 1, xp: 200 },
  Legend: { money: 420_000n, limit: 1, xp: 260 },
  Mythic: { money: 650_000n, limit: 2, xp: 340 },
  "Mythical Honor": { money: 1_000_000n, limit: 2, xp: 450 },
  "Mythical Glory": { money: 1_500_000n, limit: 2, xp: 600 },
  "Immortal [MAX]": { money: 2_200_000n, limit: 2, xp: 850 },
};

export const DEPOSITO_MIN_AMOUNT = 1_000_000n;
export const DEPOSITO_MAX_PRINCIPAL = 250_000_000n;
export const DEPOSITO_DAILY_INTEREST_PERCENT = 0.6;
export const DEPOSITO_MAX_INTEREST_DAYS = 7;
export const DEPOSITO_LOCK_MS = 7 * 24 * 60 * 60 * 1000;
export const DEPOSITO_EARLY_PENALTY_PERCENT = 5;
