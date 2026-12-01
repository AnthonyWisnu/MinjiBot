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
 * Memotong denda kegagalan PvP/pajak sebesar 5% dari dompet (maks Rp 250rb) secara atomik dalam transaksi.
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
): Promise<{ failFine: bigint; actorMoneyAfter: bigint }> {
  const { tx, txRepo, actor, nextState, groupJid, actorJid, targetJid, correlationId, note } = input;
  const failFine = minBigInt(MAX_PVP_FAIL_FINE, percentOfBigInt(actor.moneyBalance, 5));
  const extraData = {
    ...(input.xpIncrement && input.xpIncrement > 0
      ? { experience: { increment: input.xpIncrement } }
      : {}),
    rpgState: serializeRpgState(nextState),
  };

  if (failFine <= 0n) {
    await tx.groupMemberProfile.update({ where: { id: actor.id }, data: extraData });
    return { failFine: 0n, actorMoneyAfter: actor.moneyBalance };
  }

  const debitRes = await tx.groupMemberProfile.updateMany({
    where: { id: actor.id, moneyBalance: { gte: failFine } },
    data: { moneyBalance: { decrement: failFine }, ...extraData },
  });
  if (debitRes.count === 0) {
    throw new AppUserError(input.errorMessage);
  }

  const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: actor.id } });
  await txRepo.create(
    {
      profileId: actor.id,
      groupJid,
      userJid: actorJid,
      targetUserJid: targetJid,
      asset: MemberTransactionAsset.MONEY,
      type: MemberTransactionType.RPG_LOSS,
      amount: -failFine,
      balanceBefore: actor.moneyBalance,
      balanceAfter: updated.moneyBalance,
      correlationId,
      note,
    },
    tx,
  );
  return { failFine, actorMoneyAfter: updated.moneyBalance };
}
