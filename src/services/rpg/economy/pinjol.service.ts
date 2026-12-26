import type { GroupMemberProfile } from "@prisma/client";
import { minBigInt } from "../../../utils/currency";
import { resolveRank } from "../../member/rank.service";
import { resolveEffectiveLevel } from "../../member/level.service";
import {
  PINJOL_COLLATERAL_MIN_CAREER_LEVEL,
  PINJOL_MAX_BY_RANK,
} from "../careerPrestigeCatalog";
import { computeLoanLateFee, computeMemberNetWorthBreakdown, getLoanTotalDue } from "../netWorth";
import { parseRpgState, withLoan, type MemberRpgState } from "../rpgState";
import { P2P_MIN_LEVEL } from "./p2pSecurity.guard";

export function hasPinjolCollateral(state: MemberRpgState): boolean {
  const hasCareerCollateral =
    state.career !== null && state.career.level >= PINJOL_COLLATERAL_MIN_CAREER_LEVEL;
  const hasPropertyCollateral = Object.values(state.properties).some((quantity) => quantity > 0);
  return hasCareerCollateral || hasPropertyCollateral;
}

export function getLoanCollateralLimit(profile: GroupMemberProfile, now: Date): bigint {
  const state = parseRpgState(profile.rpgState);
  if (resolveEffectiveLevel(profile) < P2P_MIN_LEVEL || !hasPinjolCollateral(state)) return 0n;
  const ceiling = computeMemberNetWorthBreakdown(profile, now).netWorth / 2n;
  return minBigInt(ceiling, PINJOL_MAX_BY_RANK[resolveRank(profile.experience)]);
}

export function applyDebtCollectorSeizure(
  state: MemberRpgState,
  grossIncome: bigint,
  nowMs: number,
): { nextState: MemberRpgState; netIncome: bigint; debtSeized: bigint; remainingDebt: bigint } {
  if (grossIncome <= 0n || !state.loan || nowMs <= state.loan.dueAt) {
    return {
      nextState: state,
      netIncome: grossIncome,
      debtSeized: 0n,
      remainingDebt: getLoanTotalDue(state, nowMs),
    };
  }
  const { effectiveDays, lateFee } = computeLoanLateFee(state.loan, nowMs);
  const totalDue = BigInt(state.loan.principal) + BigInt(state.loan.interest) + lateFee;
  if (totalDue <= 0n) {
    return {
      nextState: withLoan(state, null),
      netIncome: grossIncome,
      debtSeized: 0n,
      remainingDebt: 0n,
    };
  }
  // Debt collector menyita hingga 50% penghasilan hingga utang + bunga + denda telat lunas
  const maxSeize = grossIncome / 2n;
  const seized = totalDue < maxSeize ? totalDue : maxSeize;
  const remaining = totalDue - seized;

  let nextState: MemberRpgState;
  if (remaining <= 0n) {
    nextState = withLoan(state, null);
  } else {
    const accruedInterest = BigInt(state.loan.interest) + lateFee;
    const interestPaid = seized < accruedInterest ? seized : accruedInterest;
    const principalPaid = seized - interestPaid;
    const nextInterest = accruedInterest - interestPaid;
    const nextPrincipal = BigInt(state.loan.principal) - principalPaid;
    nextState = withLoan(state, {
      ...state.loan,
      principal: (nextPrincipal > 0n ? nextPrincipal : 0n).toString(),
      interest: (nextInterest > 0n ? nextInterest : 0n).toString(),
      ...(effectiveDays > 0 ? { lateFeeDaysSettled: effectiveDays } : {}),
    });
  }

  return {
    nextState,
    netIncome: grossIncome - seized,
    debtSeized: seized,
    remainingDebt: remaining,
  };
}
