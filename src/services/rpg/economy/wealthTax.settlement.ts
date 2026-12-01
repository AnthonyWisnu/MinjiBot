import { lockTenantRow } from "../../../repositories/economyLocks.repository";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { InvalidAmountError } from "../../../types/memberEconomy";
import { MAX_SAFE_MONEY_BIGINT, minBigInt } from "../../../utils/currency";
import { getPendingWealthTax, withPendingWealthTax, type MemberRpgState } from "../rpgState";
import type { AutoWealthTaxTx, AutoWealthTaxTxRepo } from "./wealthTax.types";

/**
 * Menyetor pajak atau pungutan sistem ke kas grup (`treasuryBalance`) secara aman di dalam transaksi.
 */
export async function creditTreasuryInTx(
  tx: Pick<AutoWealthTaxTx, "tenantGroup">,
  groupJid: string,
  amount: bigint,
  requireFullAmount = false,
): Promise<bigint | null> {
  if (amount <= 0n || !tx.tenantGroup) {
    return null;
  }
  await lockTenantRow(tx, groupJid);
  const tenant = await tx.tenantGroup.findUnique({ where: { groupJid } });
  if (!tenant || typeof tenant.treasuryBalance !== "bigint") {
    return null;
  }
  if (requireFullAmount && tenant.treasuryBalance + amount > MAX_SAFE_MONEY_BIGINT) {
    throw new InvalidAmountError("Kas grup sudah mencapai batas maksimum.");
  }
  const nextTreasury = minBigInt(MAX_SAFE_MONEY_BIGINT, tenant.treasuryBalance + amount);
  await tx.tenantGroup.update({
    where: { groupJid },
    data: { treasuryBalance: nextTreasury },
  });
  return nextTreasury;
}

/**
 * Melunasi sisa tunggakan pajak Net Worth (hingga 35% per pencairan) saat menerima pendapatan aktif/investasi,
 * lalu menyetorkan ke Kas Negara tanpa menghapus aset fisik milik member.
 */
export async function settlePendingWealthTaxFromInflowInTx(input: {
  tx: AutoWealthTaxTx;
  profileId: string;
  groupJid: string;
  userJid: string;
  grossInflow: bigint;
  walletBefore: bigint;
  walletDebited?: boolean;
  state: MemberRpgState;
  correlationId: string;
  txRepo?: AutoWealthTaxTxRepo;
}): Promise<{ settledTax: bigint; netInflow: bigint; nextState: MemberRpgState }> {
  const {
    tx,
    profileId,
    groupJid,
    userJid,
    grossInflow,
    walletBefore,
    walletDebited,
    state,
    correlationId,
    txRepo,
  } = input;
  const pending = getPendingWealthTax(state);
  if (pending <= 0n || grossInflow <= 0n) {
    return { settledTax: 0n, netInflow: grossInflow, nextState: state };
  }

  const maxSeize = (grossInflow * 35n) / 100n;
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
    balanceAfter: walletDebited ? walletBefore - settledTax : walletBefore,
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
