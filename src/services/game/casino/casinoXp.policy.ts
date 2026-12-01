import { toWibDateKey } from "../../../utils/wibDate";
import type { DailyCasinoXp, MemberRpgState } from "../../rpg/state/rpgState.types";

export const CASINO_DAILY_XP_LIMIT = 450;

export function parseDailyCasinoXp(raw?: unknown): DailyCasinoXp {
  const data = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  return {
    dateKey: typeof data.dateKey === "string" ? data.dateKey.slice(0, 10) : "",
    amount: typeof data.amount === "number" && Number.isSafeInteger(data.amount) ? Math.max(0, data.amount) : 0,
  };
}

export function reserveCasinoXp(state: MemberRpgState, requestedXp: number, nowMs: number): {
  xp: number;
  used: number;
  limit: number;
  nextState: MemberRpgState;
} {
  const dateKey = toWibDateKey(new Date(nowMs));
  const previous = state.dailyCasinoXp.dateKey === dateKey ? state.dailyCasinoXp.amount : 0;
  const xp = Math.max(0, Math.min(Math.floor(requestedXp), CASINO_DAILY_XP_LIMIT - previous));
  const used = previous + xp;
  return { xp, used, limit: CASINO_DAILY_XP_LIMIT, nextState: { ...state, dailyCasinoXp: { dateKey, amount: used } } };
}
