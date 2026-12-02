import type { MemberRpgState } from "./rpgState.types";

export const DAILY_WORLD_BOSS_HIT_CAP = 10;
export const DAILY_PAID_SINK_XP_CAP = 1_500;
export const DAILY_FARM_XP_CAP = 2_000;
export const DAILY_COOK_XP_CAP = 500;
export const DAILY_GIVEAWAY_RECEIVE_CAP = 5_000_000n;

export function getDailyActivityForDay(
  state: MemberRpgState,
  dateKey: string,
): MemberRpgState["dailyActivity"] {
  if (state.dailyActivity.dateKey === dateKey) {
    return state.dailyActivity;
  }
  return {
    dateKey,
    jobCount: 0,
    adventureCount: 0,
    shiftCount: 0,
    alchemyXp: 0,
    petCareXp: 0,
    worldBossHits: 0,
    paidSinkXp: 0,
    farmXp: 0,
    cookXp: 0,
    giveawayReceived: "0",
  };
}

export function withDailyActivityUpdated(
  state: MemberRpgState,
  dateKey: string,
  deltas: Partial<Omit<MemberRpgState["dailyActivity"], "dateKey" | "giveawayReceived">> & {
    giveawayReceivedDelta?: bigint;
  },
): MemberRpgState {
  const cur = getDailyActivityForDay(state, dateKey);
  const curGiveaway = /^\d+$/.test(cur.giveawayReceived) ? BigInt(cur.giveawayReceived) : 0n;
  const addGiveaway =
    deltas.giveawayReceivedDelta && deltas.giveawayReceivedDelta > 0n
      ? deltas.giveawayReceivedDelta
      : 0n;
  return {
    ...state,
    dailyActivity: {
      dateKey,
      jobCount: cur.jobCount + Math.max(0, Math.floor(deltas.jobCount ?? 0)),
      adventureCount: cur.adventureCount + Math.max(0, Math.floor(deltas.adventureCount ?? 0)),
      shiftCount: cur.shiftCount + Math.max(0, Math.floor(deltas.shiftCount ?? 0)),
      alchemyXp: cur.alchemyXp + Math.max(0, Math.floor(deltas.alchemyXp ?? 0)),
      petCareXp: cur.petCareXp + Math.max(0, Math.floor(deltas.petCareXp ?? 0)),
      worldBossHits: cur.worldBossHits + Math.max(0, Math.floor(deltas.worldBossHits ?? 0)),
      paidSinkXp: cur.paidSinkXp + Math.max(0, Math.floor(deltas.paidSinkXp ?? 0)),
      farmXp: cur.farmXp + Math.max(0, Math.floor(deltas.farmXp ?? 0)),
      cookXp: (cur.cookXp ?? 0) + Math.max(0, Math.floor(deltas.cookXp ?? 0)),
      giveawayReceived: (curGiveaway + addGiveaway).toString(),
    },
  };
}

export function getRemainingDailyGiveawayAllowance(state: MemberRpgState, dateKey: string): bigint {
  const cur = getDailyActivityForDay(state, dateKey);
  const used = /^\d+$/.test(cur.giveawayReceived) ? BigInt(cur.giveawayReceived) : 0n;
  return used >= DAILY_GIVEAWAY_RECEIVE_CAP ? 0n : DAILY_GIVEAWAY_RECEIVE_CAP - used;
}

export function reserveCappedDailyXp(
  state: MemberRpgState,
  dateKey: string,
  bucket: "paidSinkXp" | "farmXp" | "cookXp",
  requestedXp: number,
): { xpGranted: number; nextState: MemberRpgState } {
  const cap =
    bucket === "paidSinkXp"
      ? DAILY_PAID_SINK_XP_CAP
      : bucket === "farmXp"
        ? DAILY_FARM_XP_CAP
        : DAILY_COOK_XP_CAP;
  const cur = getDailyActivityForDay(state, dateKey)[bucket] ?? 0;
  const remaining = Math.max(0, cap - cur);
  const xpGranted = Math.max(0, Math.min(Math.floor(requestedXp), remaining));
  if (xpGranted <= 0) {
    return { xpGranted: 0, nextState: state };
  }
  return {
    xpGranted,
    nextState: withDailyActivityUpdated(state, dateKey, { [bucket]: xpGranted }),
  };
}
