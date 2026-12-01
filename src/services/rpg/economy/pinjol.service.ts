import type { GroupMemberProfile } from "@prisma/client";
import { minBigInt } from "../../../utils/currency";
import { resolveRank } from "../../member/rank.service";
import { resolveEffectiveLevel } from "../../member/level.service";
import { PINJOL_MAX_BY_RANK } from "../careerPrestigeCatalog";
import { computeMemberNetWorthBreakdown, getLoanTotalDue } from "../netWorth";
import { parseRpgState, withLoan, type MemberRpgState } from "../rpgState";
import { P2P_MIN_LEVEL } from "./p2pSecurity.guard";

export function getLoanCollateralLimit(profile: GroupMemberProfile, now: Date): bigint {
  const state = parseRpgState(profile.rpgState);
  const hasCollateral =
    state.career !== null || Object.values(state.properties).some((quantity) => quantity > 0);
  if (resolveEffectiveLevel(profile) < P2P_MIN_LEVEL || !hasCollateral) return 0n;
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
      remainingDebt: getLoanTotalDue(state),
    };
  }
  const totalDue = getLoanTotalDue(state);
  if (totalDue <= 0n) {
    return {
      nextState: withLoan(state, null),
      netIncome: grossIncome,
      debtSeized: 0n,
      remainingDebt: 0n,
    };
  }
  // Debt collector menyita hingga 50% penghasilan hingga utang lunas
  const maxSeize = grossIncome / 2n;
  const seized = totalDue < maxSeize ? totalDue : maxSeize;
  const remaining = totalDue - seized;

  let nextState: MemberRpgState;
  if (remaining <= 0n) {
    nextState = withLoan(state, null);
  } else {
    const oldInterest = BigInt(state.loan.interest);
    const interestPaid = seized < oldInterest ? seized : oldInterest;
    const principalPaid = seized - interestPaid;
    const nextInterest = oldInterest - interestPaid;
    const nextPrincipal = BigInt(state.loan.principal) - principalPaid;
    nextState = withLoan(state, {
      ...state.loan,
      principal: (nextPrincipal > 0n ? nextPrincipal : 0n).toString(),
      interest: (nextInterest > 0n ? nextInterest : 0n).toString(),
    });
  }

  return {
    nextState,
    netIncome: grossIncome - seized,
    debtSeized: seized,
    remainingDebt: remaining,
  };
}
