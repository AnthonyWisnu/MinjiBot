import { percentOfBigInt } from "../../../utils/currency";
import {
  DEPOSITO_DAILY_INTEREST_PERCENT,
  DEPOSITO_EARLY_PENALTY_PERCENT,
  DEPOSITO_LOCK_MS,
  DEPOSITO_MAX_INTEREST_DAYS,
} from "../rpgExpansionCatalog";
import type { MemberRpgState } from "../rpgState";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface DepositoBreakdown {
  active: boolean;
  principal: bigint;
  depositedAt: number;
  daysHeld: number;
  ratePercent: number;
  accruedInterest: bigint;
  earlyPenalty: bigint;
  totalWithdrawValue: bigint;
}

export function resolveDepositoBreakdown(state: MemberRpgState, nowMs: number): DepositoBreakdown {
  if (!state.deposito) {
    return {
      active: false, principal: 0n, depositedAt: 0, daysHeld: 0,
      ratePercent: DEPOSITO_DAILY_INTEREST_PERCENT, accruedInterest: 0n,
      earlyPenalty: 0n, totalWithdrawValue: 0n,
    };
  }
  const principal = BigInt(state.deposito.principal);
  const elapsedMs = Math.max(0, nowMs - state.deposito.depositedAt);
  const daysHeld = Math.min(DEPOSITO_MAX_INTEREST_DAYS, Math.floor(elapsedMs / MS_PER_DAY));
  const ratePercent = Math.min(DEPOSITO_DAILY_INTEREST_PERCENT, state.deposito.ratePercent);
  const accruedInterest = percentOfBigInt(principal, daysHeld * ratePercent);
  const earlyPenalty = elapsedMs < DEPOSITO_LOCK_MS
    ? percentOfBigInt(principal, DEPOSITO_EARLY_PENALTY_PERCENT)
    : 0n;
  return {
    active: true, principal, depositedAt: state.deposito.depositedAt, daysHeld,
    ratePercent, accruedInterest, earlyPenalty,
    totalWithdrawValue: principal + accruedInterest - earlyPenalty,
  };
}
