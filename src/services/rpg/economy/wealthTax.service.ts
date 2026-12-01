import {
  MemberTransactionAsset,
  MemberTransactionType,
} from "@prisma/client";
import { roleGuard } from "../../../guards/roleGuard";
import { AUTO_WEALTH_TAX_THRESHOLD } from "./wealthTax.policy";
import { minBigInt } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { computeMemberNetWorthBreakdown, rankProfilesByNetWorth } from "../netWorth";
import {
  getPendingWealthTax,
  serializeRpgState,
  withAutoWealthTaxDay,
  withDeposito,
  withPendingWealthTax,
  type MemberRpgState,
} from "../rpgState";
import type { AutoWealthTaxTx, AutoWealthTaxTxRepo, AutoWealthTaxOutcome } from "./wealthTax.types";
import { computeAutoWealthTax } from "./wealthTax.formula";
import { creditTreasuryInTx } from "./wealthTax.settlement";

/**
 * Memungut pajak kekayaan harian otomatis (1x per hari WIB) berbasis Net Worth untuk Top 10 grup
 * yang Net Worth-nya > Rp 200 juta, dengan prioritas potong aman:
 * Bank -> Dompet -> Pokok Deposito -> Tunggakan Pajak yang dibayar dari pendapatan berikutnya.
 */
export async function applyDailyAutoWealthTaxInTx(input: {
  tx: AutoWealthTaxTx;
  profileId: string;
  groupJid: string;
  userJid: string;
  currentWallet: bigint;
  currentBank: bigint;
  state: MemberRpgState;
  todayKey: string;
  correlationId: string;
  txRepo?: AutoWealthTaxTxRepo;
  now?: Date;
}): Promise<AutoWealthTaxOutcome> {
  const {
    tx,
    profileId,
    groupJid,
    userJid,
    currentWallet,
    currentBank,
    state,
    todayKey,
    correlationId,
    txRepo,
    now = new Date(),
  } = input;

  const existingPending = getPendingWealthTax(state);
  const noopResult: AutoWealthTaxOutcome = {
    taxPaid: 0n,
    depositoDebit: 0n,
    pendingTaxAdded: 0n,
    pendingTaxAfter: existingPending,
    walletAfter: currentWallet,
    bankAfter: currentBank,
    nextState: state,
  };

  if (state.autoWealthTaxDay === todayKey || roleGuard.isSuperOwner(userJid)) {
    return noopResult;
  }

  const serializedCurrent = serializeRpgState(state);
  const normUser = normalizeUserJid(userJid);
  let basisNetWorth = computeMemberNetWorthBreakdown(
    {
      moneyBalance: currentWallet,
      bankBalance: currentBank,
      rpgState: serializedCurrent,
    },
    now,
  ).netWorth;
  if (basisNetWorth <= AUTO_WEALTH_TAX_THRESHOLD) return noopResult;

  if (tx.groupMemberProfile?.findMany) {
    const allProfiles = await tx.groupMemberProfile.findMany({ where: { groupJid } });
    if (allProfiles.length > 0) {
      const hasCaller = allProfiles.some((p) => normalizeUserJid(p.userJid) === normUser);
      const merged = allProfiles.map((p) =>
        normalizeUserJid(p.userJid) === normUser
          ? {
              ...p,
              moneyBalance: currentWallet,
              bankBalance: currentBank,
              rpgState: serializedCurrent,
            }
          : p,
      );
      if (!hasCaller) {
        merged.push({
          id: profileId,
          groupJid,
          userJid: normUser,
          moneyBalance: currentWallet,
          bankBalance: currentBank,
          rpgState: serializedCurrent,
          pointsBalance: 0,
          limitBalance: 0,
          reservedLimit: 0,
          experience: 0,
          level: 1,
          totalMoneyEarned: 0n,
          totalPointsEarned: 0,
          totalLimitsEarned: 0,
          totalGamesPlayed: 0,
          totalGamesWon: 0,
          currentStreak: 0,
          longestStreak: 0,
          lastDailyClaimAt: null,
          lastWeeklyClaimAt: null,
          lastMonthlyClaimAt: null,
          partnerJid: null,
          partnerSince: null,
          messageCount: 0,
          lastActiveAt: now,
          createdAt: now,
          updatedAt: now,
        });
      }

      const ranked = rankProfilesByNetWorth(merged, now);
      const callerEntry = ranked.find(
        (entry) => normalizeUserJid(entry.profile.userJid) === normUser,
      );
      if (!callerEntry || callerEntry.rank > 10) {
        return noopResult;
      }
      basisNetWorth = callerEntry.breakdown.netWorth;
    }
  }

  const taxDue = computeAutoWealthTax(basisNetWorth);
  if (taxDue <= 0n || !tx.groupMemberProfile?.updateMany) {
    return noopResult;
  }

  const bankDebit = minBigInt(currentBank, taxDue);
  const remAfterBank = taxDue - bankDebit;
  const walletDebit = minBigInt(currentWallet, remAfterBank);
  const remAfterCash = remAfterBank - walletDebit;

  let depositoDebit = 0n;
  let stateAfterDep = state;
  if (remAfterCash > 0n && state.deposito) {
    const depPrincipal = BigInt(state.deposito.principal);
    if (depPrincipal > 0n) {
      depositoDebit = minBigInt(depPrincipal, remAfterCash);
      const nextDepPrincipal = depPrincipal - depositoDebit;
      stateAfterDep =
        nextDepPrincipal > 0n
          ? withDeposito(state, { ...state.deposito, principal: nextDepPrincipal.toString() })
          : withDeposito(state, null);
    }
  }

  const pendingTaxAdded = remAfterCash - depositoDebit;
  const pendingTaxAfter = existingPending + pendingTaxAdded;
  const nextState = withPendingWealthTax(
    withAutoWealthTaxDay(stateAfterDep, todayKey),
    pendingTaxAfter,
  );

  const debitRes = await tx.groupMemberProfile.updateMany({
    where: {
      id: profileId,
      ...(bankDebit > 0n ? { bankBalance: { gte: bankDebit } } : {}),
      ...(walletDebit > 0n ? { moneyBalance: { gte: walletDebit } } : {}),
    },
    data: {
      ...(bankDebit > 0n ? { bankBalance: { decrement: bankDebit } } : {}),
      ...(walletDebit > 0n ? { moneyBalance: { decrement: walletDebit } } : {}),
      rpgState: serializeRpgState(nextState),
    },
  });

  if (debitRes.count === 0) {
    return noopResult;
  }

  const totalPaidNow = bankDebit + walletDebit + depositoDebit;
  if (totalPaidNow > 0n) {
    await creditTreasuryInTx(tx, groupJid, totalPaidNow);
  }

  const bankAfter = currentBank - bankDebit;
  const walletAfter = currentWallet - walletDebit;
  const entries: {
    profileId: string;
    groupJid: string;
    userJid: string;
    asset: MemberTransactionAsset;
    type: MemberTransactionType;
    amount: bigint;
    balanceBefore: bigint;
    balanceAfter: bigint;
    correlationId: string;
    idempotencyKey: string;
    note: string;
  }[] = [];

  if (bankDebit > 0n) {
    entries.push({
      profileId,
      groupJid,
      userJid,
      asset: MemberTransactionAsset.BANK,
      type: MemberTransactionType.TAX_DEBIT,
      amount: -bankDebit,
      balanceBefore: currentBank,
      balanceAfter: bankAfter,
      correlationId,
      idempotencyKey: `auto_wealth_tax:${groupJid}:${userJid}:${todayKey}:bank`,
      note: "auto_wealth_tax_networth_bank",
    });
  }
  if (walletDebit > 0n) {
    entries.push({
      profileId,
      groupJid,
      userJid,
      asset: MemberTransactionAsset.MONEY,
      type: MemberTransactionType.TAX_DEBIT,
      amount: -walletDebit,
      balanceBefore: currentWallet,
      balanceAfter: walletAfter,
      correlationId,
      idempotencyKey: `auto_wealth_tax:${groupJid}:${userJid}:${todayKey}:wallet`,
      note: "auto_wealth_tax_networth_wallet",
    });
  }
  if (depositoDebit > 0n) {
    const depBefore = state.deposito ? BigInt(state.deposito.principal) : depositoDebit;
    entries.push({
      profileId,
      groupJid,
      userJid,
      asset: MemberTransactionAsset.MONEY,
      type: MemberTransactionType.TAX_DEBIT,
      amount: -depositoDebit,
      balanceBefore: depBefore,
      balanceAfter: depBefore - depositoDebit,
      correlationId,
      idempotencyKey: `auto_wealth_tax:${groupJid}:${userJid}:${todayKey}:deposito`,
      note: "auto_wealth_tax_networth_deposito",
    });
  }

  if (entries.length > 0) {
    if (txRepo) {
      for (const entry of entries) {
        await txRepo.create(entry, tx);
      }
    } else if (tx.groupMemberTransaction?.createMany) {
      await tx.groupMemberTransaction.createMany({ data: entries });
    }
  }

  return {
    taxPaid: totalPaidNow,
    depositoDebit,
    pendingTaxAdded,
    pendingTaxAfter,
    walletAfter,
    bankAfter,
    nextState,
  };
}
