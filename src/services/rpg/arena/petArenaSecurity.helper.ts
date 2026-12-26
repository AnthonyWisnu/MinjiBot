import { AppUserError } from "../../../errors/appUserError";
import { formatRemainingDuration, formatRupiah } from "../../../utils/currency";
import { toWibDateKey } from "../../../utils/wibDate";
import type { MemberRpgState, PetArenaPairUsage } from "../state/rpgState.types";
import { PET_ARENA_MAX_STORED_PAIRS } from "./petArenaHistory.parser";

export const PET_ARENA_PAIR_COOLDOWN_MS = 3 * 60 * 60 * 1000;
export const PET_ARENA_SAME_PAIR_DAILY_MATCH_CAP = 2;
export const PET_ARENA_SAME_PAIR_DAILY_BET_CAP = 2_000_000n;
export const PET_ARENA_MAX_POWER_DIFF = 220;

export function getPetArenaDailyLossCap(level: number): bigint {
  const safeLevel = Math.max(1, Math.floor(level));
  if (safeLevel >= 150) return 20_000_000n;
  if (safeLevel >= 75) return 10_000_000n;
  if (safeLevel >= 30) return 4_000_000n;
  return 2_000_000n;
}

function toBigInt(value: string): bigint {
  return /^\d+$/.test(value) ? BigInt(value) : 0n;
}

function getTodayPairUsage(
  state: MemberRpgState,
  opponentJid: string,
  todayKey: string,
): { count: number; betTotal: bigint; lastAt: number } {
  const entry = state.petArenaHistory.pairs[opponentJid];
  if (!entry) return { count: 0, betTotal: 0n, lastAt: 0 };
  if (entry.dateKey !== todayKey) {
    return { count: 0, betTotal: 0n, lastAt: entry.lastAt };
  }
  return {
    count: entry.count,
    betTotal: toBigInt(entry.betTotal),
    lastAt: entry.lastAt,
  };
}

function getTodayLossTotal(state: MemberRpgState, todayKey: string): bigint {
  if (state.petArenaHistory.dateKey !== todayKey) return 0n;
  return toBigInt(state.petArenaHistory.totalLoss);
}

export interface PetArenaFairPlayInput {
  stateA: MemberRpgState;
  stateB: MemberRpgState;
  jidA: string;
  jidB: string;
  effectiveLevelA: number;
  effectiveLevelB: number;
  powerA: number;
  powerB: number;
  bet: bigint;
  nowMs: number;
}

export function assertPetArenaFairPlay(input: PetArenaFairPlayInput): { samePairCountToday: number } {
  const powerDiff = Math.abs(input.powerA - input.powerB);
  if (powerDiff > PET_ARENA_MAX_POWER_DIFF) {
    throw new AppUserError(
      `Selisih Power pet terlalu jomplang (*${String(powerDiff)}* > ${String(PET_ARENA_MAX_POWER_DIFF)}). Cari lawan yang kekuatan pet-nya lebih seimbang!`,
    );
  }

  const todayKey = toWibDateKey(new Date(input.nowMs));
  const usageA = getTodayPairUsage(input.stateA, input.jidB, todayKey);
  const usageB = getTodayPairUsage(input.stateB, input.jidA, todayKey);

  const lastPairAt = Math.max(usageA.lastAt, usageB.lastAt);
  const pairRemainingMs = PET_ARENA_PAIR_COOLDOWN_MS - (input.nowMs - lastPairAt);
  if (lastPairAt > 0 && pairRemainingMs > 0) {
    throw new AppUserError(
      `Pasangan pet ini baru saja bertarung! Bisa *.sabungpet* melawan lawan yang sama dalam *${formatRemainingDuration(pairRemainingMs)}* (lawan lain tetap 12 menit).`,
    );
  }

  const samePairCountToday = Math.max(usageA.count, usageB.count);
  if (samePairCountToday >= PET_ARENA_SAME_PAIR_DAILY_MATCH_CAP) {
    throw new AppUserError(
      `Batas bertarung melawan lawan yang sama hari ini (${String(PET_ARENA_SAME_PAIR_DAILY_MATCH_CAP)}x/hari WIB) sudah tercapai. Cari penantang lain!`,
    );
  }

  const samePairBetToday = usageA.betTotal > usageB.betTotal ? usageA.betTotal : usageB.betTotal;
  if (samePairBetToday + input.bet > PET_ARENA_SAME_PAIR_DAILY_BET_CAP) {
    const rem =
      PET_ARENA_SAME_PAIR_DAILY_BET_CAP > samePairBetToday
        ? PET_ARENA_SAME_PAIR_DAILY_BET_CAP - samePairBetToday
        : 0n;
    throw new AppUserError(
      `Batas taruhan harian melawan lawan yang sama (${formatRupiah(PET_ARENA_SAME_PAIR_DAILY_BET_CAP)}/hari WIB) tercapai. Sisa kuota pasangan ini: ${formatRupiah(rem)}.`,
    );
  }

  const capA = getPetArenaDailyLossCap(input.effectiveLevelA);
  const capB = getPetArenaDailyLossCap(input.effectiveLevelB);
  const lossA = getTodayLossTotal(input.stateA, todayKey);
  const lossB = getTodayLossTotal(input.stateB, todayKey);

  if (lossA + input.bet > capA) {
    const rem = capA > lossA ? capA - lossA : 0n;
    throw new AppUserError(
      `Batas taruhan harian *.sabungpet* kamu (${formatRupiah(capA)}/hari WIB) sudah tercapai. Sisa kuota hari ini: ${formatRupiah(rem)}.`,
    );
  }
  if (lossB + input.bet > capB) {
    throw new AppUserError(
      `Lawan sudah mencapai batas taruhan harian *.sabungpet* (${formatRupiah(capB)}/hari WIB). Cari penantang lain!`,
    );
  }

  return { samePairCountToday };
}

function updateMemberArenaHistory(
  state: MemberRpgState,
  opponentJid: string,
  bet: bigint,
  lostAmount: bigint,
  todayKey: string,
  nowMs: number,
): MemberRpgState {
  const prevUsage = getTodayPairUsage(state, opponentJid, todayKey);
  const nextPairs: Record<string, PetArenaPairUsage> = {
    ...state.petArenaHistory.pairs,
    [opponentJid]: {
      dateKey: todayKey,
      count: prevUsage.count + 1,
      betTotal: (prevUsage.betTotal + bet).toString(),
      lastAt: nowMs,
    },
  };

  const keys = Object.keys(nextPairs);
  if (keys.length > PET_ARENA_MAX_STORED_PAIRS) {
    keys.sort((a, b) => (nextPairs[b]?.lastAt ?? 0) - (nextPairs[a]?.lastAt ?? 0));
    for (const staleKey of keys.slice(PET_ARENA_MAX_STORED_PAIRS)) {
      Reflect.deleteProperty(nextPairs, staleKey);
    }
  }

  const prevLoss = getTodayLossTotal(state, todayKey);
  return {
    ...state,
    petArenaHistory: {
      dateKey: todayKey,
      totalLoss: (prevLoss + lostAmount).toString(),
      pairs: nextPairs,
    },
  };
}

export function withRecordedPetArenaPair(
  winnerState: MemberRpgState,
  loserState: MemberRpgState,
  winnerJid: string,
  loserJid: string,
  bet: bigint,
  nowMs: number,
): { winnerState: MemberRpgState; loserState: MemberRpgState } {
  const todayKey = toWibDateKey(new Date(nowMs));
  return {
    winnerState: updateMemberArenaHistory(winnerState, loserJid, bet, 0n, todayKey, nowMs),
    loserState: updateMemberArenaHistory(loserState, winnerJid, bet, bet, todayKey, nowMs),
  };
}
