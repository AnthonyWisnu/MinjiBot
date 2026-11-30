import {
  MemberTransactionAsset,
  MemberTransactionType,
  type GroupMemberProfile,
} from "@prisma/client";

import { roleGuard } from "../../guards/roleGuard";
import { MAX_SAFE_MONEY_BIGINT, minBigInt } from "../../utils/currency";
import { normalizeUserJid } from "../../utils/jid";
import { computeMemberNetWorthBreakdown, rankProfilesByNetWorth } from "./netWorth";
import {
  getPendingWealthTax,
  serializeRpgState,
  withAutoWealthTaxDay,
  withDeposito,
  withPendingWealthTax,
  type MemberRpgState,
} from "./rpgState";

export const AUTO_WEALTH_TAX_THRESHOLD = 2_000_000_000n; // Bebas pajak <= Rp 2 Miliar
export const AUTO_WEALTH_TAX_TIER1_MAX = 10_000_000_000n; // Rp 2 M - Rp 10 M
export const AUTO_WEALTH_TAX_TIER2_MAX = 50_000_000_000n; // > Rp 10 M - Rp 50 M
export const AUTO_WEALTH_TAX_TIER1_BPS = 15n; // 0,15% per hari WIB
export const AUTO_WEALTH_TAX_TIER2_BPS = 20n; // 0,20% per hari WIB
export const AUTO_WEALTH_TAX_TIER3_BPS = 25n; // 0,25% per hari WIB (> Rp 50 M)
export const AUTO_WEALTH_TAX_DAILY_CAP = 1_000_000_000n; // Batas aman maks Rp 1 Miliar/hari WIB

export interface AutoWealthTaxTx {
  groupMemberProfile?: {
    updateMany(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }): Promise<{ count: number }>;
    findMany?(args: { where: Record<string, unknown> }): Promise<GroupMemberProfile[]>;
  };
  tenantGroup?: {
    findUnique(args: { where: { groupJid: string } }): Promise<{ treasuryBalance: bigint } | null>;
    update(args: {
      where: { groupJid: string };
      data: { treasuryBalance: bigint };
    }): Promise<unknown>;
  };
  groupMemberTransaction?: {
    createMany(args: {
      data: {
        profileId: string;
        groupJid: string;
        userJid: string;
        asset: MemberTransactionAsset;
        type: MemberTransactionType;
        amount: number | bigint;
        balanceBefore: number | bigint;
        balanceAfter: number | bigint;
        correlationId: string;
        idempotencyKey?: string;
        note?: string;
      }[];
    }): Promise<{ count: number }>;
  };
}

export interface AutoWealthTaxTxRepo {
  create(
    data: {
      profileId: string;
      groupJid: string;
      userJid: string;
      actorJid?: string;
      targetUserJid?: string;
      asset: MemberTransactionAsset;
      type: MemberTransactionType;
      amount: number | bigint;
      balanceBefore?: number | bigint;
      balanceAfter?: number | bigint;
      correlationId?: string;
      note?: string;
    },
    tx?: unknown,
  ): Promise<unknown>;
}

export interface AutoWealthTaxOutcome {
  taxPaid: bigint;
  depositoDebit: bigint;
  pendingTaxAdded: bigint;
  pendingTaxAfter: bigint;
  walletAfter: bigint;
  bankAfter: bigint;
  nextState: MemberRpgState;
}

/**
 * Tarif pajak progresif Net Worth (0,15% - 0,25%) sesuai tingkat kekayaan total.
 */
export function resolveAutoWealthTaxBps(netWorth: bigint): bigint {
  if (netWorth <= AUTO_WEALTH_TAX_THRESHOLD) {
    return 0n;
  }
  if (netWorth <= AUTO_WEALTH_TAX_TIER1_MAX) {
    return AUTO_WEALTH_TAX_TIER1_BPS;
  }
  if (netWorth <= AUTO_WEALTH_TAX_TIER2_MAX) {
    return AUTO_WEALTH_TAX_TIER2_BPS;
  }
  return AUTO_WEALTH_TAX_TIER3_BPS;
}

/**
 * Menghitung pajak kekayaan otomatis (0,15% - 0,25%/hari WIB, cap Rp 1 Miliar/hari)
 * atas kelebihan Net Worth > Rp 2 Miliar.
 */
export function computeAutoWealthTax(netWorth: bigint): bigint {
  if (netWorth <= AUTO_WEALTH_TAX_THRESHOLD) {
    return 0n;
  }
  const excess = netWorth - AUTO_WEALTH_TAX_THRESHOLD;
  const bps = resolveAutoWealthTaxBps(netWorth);
  const rawTax = (excess * bps) / 10_000n;
  return rawTax > AUTO_WEALTH_TAX_DAILY_CAP ? AUTO_WEALTH_TAX_DAILY_CAP : rawTax;
}

/**
 * Menyetor pajak atau pungutan sistem ke kas grup (`treasuryBalance`) secara aman di dalam transaksi.
 */
export async function creditTreasuryInTx(
  tx: AutoWealthTaxTx,
  groupJid: string,
  amount: bigint,
): Promise<bigint | null> {
  if (amount <= 0n || !tx.tenantGroup) {
    return null;
  }
  const tenant = await tx.tenantGroup.findUnique({ where: { groupJid } });
  if (!tenant) {
    return null;
  }
  const nextTreasury = minBigInt(MAX_SAFE_MONEY_BIGINT, tenant.treasuryBalance + amount);
  await tx.tenantGroup.update({
    where: { groupJid },
    data: { treasuryBalance: nextTreasury },
  });
  return nextTreasury;
}

/**
 * Melunasi sisa tunggakan pajak Net Worth (hingga 75% per pencairan) saat .panen/.dividen/.cairdeposito,
 * lalu menyetorkan ke Kas Negara tanpa menghapus aset fisik milik member.
 */
export async function settlePendingWealthTaxFromInflowInTx(input: {
  tx: AutoWealthTaxTx;
  profileId: string;
  groupJid: string;
  userJid: string;
  grossInflow: bigint;
  walletBefore: bigint;
  state: MemberRpgState;
  correlationId: string;
  txRepo?: AutoWealthTaxTxRepo;
}): Promise<{ settledTax: bigint; netInflow: bigint; nextState: MemberRpgState }> {
  const { tx, profileId, groupJid, userJid, grossInflow, walletBefore, state, correlationId, txRepo } =
    input;
  const pending = getPendingWealthTax(state);
  if (pending <= 0n || grossInflow <= 0n) {
    return { settledTax: 0n, netInflow: grossInflow, nextState: state };
  }

  const maxSeize = (grossInflow * 75n) / 100n;
  const seizeLimit = maxSeize > 0n ? maxSeize : grossInflow;
  const settledTax = minBigInt(pending, seizeLimit);
  if (settledTax <= 0n) {
    return { settledTax: 0n, netInflow: grossInflow, nextState: state };
  }

  const remainingPending = pending - settledTax;
  const nextState = withPendingWealthTax(state, remainingPending);
  await creditTreasuryInTx(tx, groupJid, settledTax);

  const entry = {
    profileId,
    groupJid,
    userJid,
    asset: MemberTransactionAsset.MONEY,
    type: MemberTransactionType.TAX_DEBIT,
    amount: -settledTax,
    balanceBefore: walletBefore,
    balanceAfter: walletBefore,
    correlationId,
    note: "pending_wealth_tax_settle",
  };

  if (txRepo) {
    await txRepo.create(entry, tx);
  } else if (tx.groupMemberTransaction?.createMany) {
    await tx.groupMemberTransaction.createMany({ data: [entry] });
  }

  return {
    settledTax,
    netInflow: grossInflow - settledTax,
    nextState,
  };
}

/**
 * Memungut pajak kekayaan harian otomatis (1x per hari WIB) berbasis Net Worth untuk Top 10 grup
 * yang Net Worth-nya > Rp 2 Miliar, dengan prioritas potong aman:
 * Bank -> Dompet -> Pokok Deposito -> Tunggakan Pajak (.panen/.dividen/.cairdeposito).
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
      rpgState: serializedCurrent as GroupMemberProfile["rpgState"],
    },
    now,
  ).netWorth;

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
              rpgState: serializedCurrent as GroupMemberProfile["rpgState"],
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
          rpgState: serializedCurrent as GroupMemberProfile["rpgState"],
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
