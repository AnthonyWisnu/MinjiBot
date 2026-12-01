import { toWibDateKey } from "../../../utils/wibDate";
import type { DailyGameRewards } from "../../rpg/state/rpgState.types";

export const GAME_DAILY_REWARD_LIMIT = 20;
export const GAME_REWARD_COOLDOWN_MS = 15_000;
export const GAME_CONSOLATION_XP_DAILY_CAP = 100;

export function parseDailyGameRewards(raw?: unknown): DailyGameRewards {
  const data = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  return {
    dateKey: typeof data.dateKey === "string" ? data.dateKey.slice(0, 10) : "",
    wins: typeof data.wins === "number" && Number.isSafeInteger(data.wins) ? Math.max(0, data.wins) : 0,
    lastRewardAt: typeof data.lastRewardAt === "number" && Number.isSafeInteger(data.lastRewardAt)
      ? Math.max(0, data.lastRewardAt) : 0,
    roundIds: Array.isArray(data.roundIds) ? data.roundIds.filter((item): item is string => typeof item === "string").slice(-GAME_DAILY_REWARD_LIMIT) : [],
    deniedRoundIds: Array.isArray(data.deniedRoundIds) ? data.deniedRoundIds.filter((item): item is string => typeof item === "string").slice(-64) : [],
    roundTotals: Array.isArray(data.roundTotals) ? data.roundTotals.flatMap((value: unknown) => {
      if (!value || typeof value !== "object" || Array.isArray(value)) return [];
      const entry = value as Record<string, unknown>;
      if (typeof entry.id !== "string") return [];
      const number = (v: unknown, max: number): number => typeof v === "number" && Number.isSafeInteger(v) ? Math.max(0, Math.min(max, v)) : 0;
      return [{ id: entry.id, points: number(entry.points, 8), xp: number(entry.xp, 40), money: number(entry.money, 10_000) }];
    }).slice(-GAME_DAILY_REWARD_LIMIT) : [],
    consolationDateKey: typeof data.consolationDateKey === "string" ? data.consolationDateKey.slice(0, 10) : "",
    consolationXp: typeof data.consolationXp === "number" && Number.isSafeInteger(data.consolationXp)
      ? Math.max(0, data.consolationXp) : 0,
  };
}

export function reserveConsolationXp(state: DailyGameRewards, requestedXp: number, now: Date): {
  xp: number;
  next: DailyGameRewards;
} {
  const dateKey = toWibDateKey(now);
  const used = state.consolationDateKey === dateKey ? (state.consolationXp ?? 0) : 0;
  const remaining = Math.max(0, GAME_CONSOLATION_XP_DAILY_CAP - used);
  const xp = Math.max(0, Math.min(Math.floor(requestedXp), remaining));
  return {
    xp,
    next: { ...state, consolationDateKey: dateKey, consolationXp: used + xp },
  };
}

export function reserveDailyGameReward(state: DailyGameRewards, now: Date, roundId?: string): {
  allowed: boolean;
  reason: "ok" | "cooldown" | "daily_cap";
  remainingCooldownMs: number;
  consolationXp: number;
  next: DailyGameRewards;
} {
  const nowMs = now.getTime();
  const dateKey = toWibDateKey(now);
  const wins = state.dateKey === dateKey ? state.wins : 0;
  const roundIds = state.dateKey === dateKey ? state.roundIds : [];
  const roundTotals = state.dateKey === dateKey ? state.roundTotals : [];
  const deniedRoundIds = state.dateKey === dateKey ? state.deniedRoundIds : [];
  const current: DailyGameRewards = { ...state, dateKey, wins, roundIds, roundTotals, deniedRoundIds };
  if (roundId && roundIds.includes(roundId)) {
    return { allowed: true, reason: "ok", remainingCooldownMs: 0, consolationXp: 0, next: current };
  }

  const elapsed = state.lastRewardAt > 0 ? nowMs - state.lastRewardAt : GAME_REWARD_COOLDOWN_MS;
  if (state.lastRewardAt > 0 && elapsed < GAME_REWARD_COOLDOWN_MS) {
    return {
      allowed: false,
      reason: "cooldown",
      remainingCooldownMs: GAME_REWARD_COOLDOWN_MS - elapsed,
      consolationXp: 0,
      next: current,
    };
  }

  if (wins >= GAME_DAILY_REWARD_LIMIT) {
    const alreadyDenied = Boolean(roundId && deniedRoundIds.includes(roundId));
    const consolationRes = alreadyDenied ? { xp: 0, next: current } : reserveConsolationXp(current, 2, now);
    const nextDenied = roundId && !alreadyDenied ? [...deniedRoundIds, roundId].slice(-64) : deniedRoundIds;
    return {
      allowed: false,
      reason: "daily_cap",
      remainingCooldownMs: 0,
      consolationXp: consolationRes.xp,
      next: { ...consolationRes.next, deniedRoundIds: nextDenied },
    };
  }

  return {
    allowed: true,
    reason: "ok",
    remainingCooldownMs: 0,
    consolationXp: 0,
    next: { ...current, wins: wins + 1, lastRewardAt: nowMs, roundIds: roundId ? [...roundIds, roundId] : roundIds },
  };
}

export function capFragmentedGameReward(state: DailyGameRewards, roundId: string | undefined, points: number, xp: number, money: bigint): {
  next: DailyGameRewards; points: number; xp: number; money: bigint;
} {
  if (!roundId) return { next: state, points, xp, money };
  const previous = state.roundTotals.find((entry) => entry.id === roundId) ?? { id: roundId, points: 0, xp: 0, money: 0 };
  const capped = {
    points: Math.max(0, Math.min(points, 8 - previous.points)),
    xp: Math.max(0, Math.min(xp, 40 - previous.xp)),
    money: money < BigInt(Math.max(0, 10_000 - previous.money)) ? money : BigInt(Math.max(0, 10_000 - previous.money)),
  };
  const total = { id: roundId, points: previous.points + capped.points, xp: previous.xp + capped.xp, money: previous.money + Number(capped.money) };
  return { ...capped, next: { ...state, roundTotals: [...state.roundTotals.filter((entry) => entry.id !== roundId), total].slice(-GAME_DAILY_REWARD_LIMIT) } };
}
