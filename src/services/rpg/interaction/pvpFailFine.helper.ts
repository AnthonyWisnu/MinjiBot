import { MemberTransactionAsset, MemberTransactionType, type GroupMemberProfile } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { minBigInt, percentOfBigInt } from "../../../utils/currency";
import { serializeRpgState, type MemberRpgState } from "../rpgState";

const MAX_PVP_FAIL_FINE = 250_000n;

interface PvpFailFineTx<TTx> {
  tx: TTx & {
    groupMemberProfile: {
      update(args: {
        where: { id: string };
        data: Record<string, unknown>;
      }): Promise<GroupMemberProfile>;
      updateMany(args: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }): Promise<{ count: number }>;
      findUniqueOrThrow(args: { where: { id: string } }): Promise<GroupMemberProfile>;
    };
  };
  txRepo: {
    create(
      data: {
        profileId: string;
        groupJid: string;
        userJid: string;
        targetUserJid?: string;
        asset: MemberTransactionAsset;
        type: MemberTransactionType;
        amount: number | bigint;
        balanceBefore?: number | bigint;
        balanceAfter?: number | bigint;
        correlationId?: string;
        note?: string;
      },
      tx?: TTx,
    ): Promise<unknown>;
  };
}

/**
 * Memotong denda kegagalan PvP/pajak sebesar 5% dari total likuid (Dompet + Bank, maks Rp 250rb)
 * secara atomik: potong Dompet dulu lalu fallback ke Bank/ATM agar tidak kebal dengan .atmall.
 */
export async function applyPvpActionFailFineInTx<TTx>(
  input: PvpFailFineTx<TTx> & {
    actor: GroupMemberProfile;
    nextState: MemberRpgState;
    groupJid: string;
    actorJid: string;
    targetJid: string;
    correlationId: string;
    note: "pvp_fail_fine" | "tax_fail_fine";
    xpIncrement?: number;
    errorMessage: string;
  },
): Promise<{
  failFine: bigint;
  walletPaid: bigint;
  bankPaid: bigint;
  actorMoneyAfter: bigint;
  actorBankAfter: bigint;
}> {
  const { tx, txRepo, actor, nextState, groupJid, actorJid, targetJid, correlationId, note } = input;
  const totalLiquid = actor.moneyBalance + actor.bankBalance;
  const failFine = minBigInt(MAX_PVP_FAIL_FINE, percentOfBigInt(totalLiquid, 5));
  const extraData = {
    ...(input.xpIncrement && input.xpIncrement > 0
      ? { experience: { increment: input.xpIncrement } }
      : {}),
    rpgState: serializeRpgState(nextState),
  };

  if (failFine <= 0n) {
    await tx.groupMemberProfile.update({ where: { id: actor.id }, data: extraData });
    return {
      failFine: 0n,
      walletPaid: 0n,
      bankPaid: 0n,
      actorMoneyAfter: actor.moneyBalance,
      actorBankAfter: actor.bankBalance,
    };
  }

  const walletPaid = minBigInt(actor.moneyBalance, failFine);
  const bankPaid = minBigInt(actor.bankBalance, failFine - walletPaid);
  const actualFine = walletPaid + bankPaid;

  const debitRes = await tx.groupMemberProfile.updateMany({
    where: {
      id: actor.id,
      ...(walletPaid > 0n ? { moneyBalance: { gte: walletPaid } } : {}),
      ...(bankPaid > 0n ? { bankBalance: { gte: bankPaid } } : {}),
    },
    data: {
      ...(walletPaid > 0n ? { moneyBalance: { decrement: walletPaid } } : {}),
      ...(bankPaid > 0n ? { bankBalance: { decrement: bankPaid } } : {}),
      ...extraData,
    },
  });
  if (debitRes.count === 0) {
    throw new AppUserError(input.errorMessage);
  }

  const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: actor.id } });
  if (walletPaid > 0n) {
    await txRepo.create(
      {
        profileId: actor.id,
        groupJid,
        userJid: actorJid,
        targetUserJid: targetJid,
        asset: MemberTransactionAsset.MONEY,
        type: MemberTransactionType.RPG_LOSS,
        amount: -walletPaid,
        balanceBefore: actor.moneyBalance,
        balanceAfter: updated.moneyBalance,
        correlationId,
        note,
      },
      tx,
    );
  }
  if (bankPaid > 0n) {
    await txRepo.create(
      {
        profileId: actor.id,
        groupJid,
        userJid: actorJid,
        targetUserJid: targetJid,
        asset: MemberTransactionAsset.BANK,
        type: MemberTransactionType.RPG_LOSS,
        amount: -bankPaid,
        balanceBefore: actor.bankBalance,
        balanceAfter: updated.bankBalance,
        correlationId,
        note: `${note}_bank`,
      },
      tx,
    );
  }
  return {
    failFine: actualFine,
    walletPaid,
    bankPaid,
    actorMoneyAfter: updated.moneyBalance,
    actorBankAfter: updated.bankBalance,
  };
}
