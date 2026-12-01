import { MemberTransactionAsset, MemberTransactionType, type GroupMemberProfile } from "@prisma/client";
import {
  DuplicateOperationError,
  InsufficientPointsError,
  InvalidAmountError,
  type CreditPointsInput,
  type DebitPointsInput,
  type SetPointsInput,
} from "../../../types/memberEconomy";
import { MAX_SAFE_ECONOMY_INT, validatePositiveAmount, validateNonNegativeAmount } from "./economyRules";
import { EconomyContext } from "./economyContext";

export abstract class Points extends EconomyContext {
  async creditPoints(input: CreditPointsInput): Promise<GroupMemberProfile> {
    validatePositiveAmount(input.amount);

    if (input.idempotencyKey) {
      const existing = await this.txRepo.findByIdempotencyKey(input.idempotencyKey);
      if (existing) {
        throw new DuplicateOperationError();
      }
    }

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(input.groupJid, input.userJid, tx);

      if (profile.pointsBalance + input.amount > MAX_SAFE_ECONOMY_INT) {
        throw new InvalidAmountError(
          `Saldo poin melebihi batas maksimum (${MAX_SAFE_ECONOMY_INT.toLocaleString("id-ID")})`,
        );
      }

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          pointsBalance: { increment: input.amount },
          totalPointsEarned: { increment: input.amount },
        },
      });

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid: input.groupJid,
          userJid: input.userJid,
          actorJid: input.actorJid,
          targetUserJid: input.targetUserJid,
          asset: MemberTransactionAsset.POINT,
          type: MemberTransactionType[input.type],
          amount: input.amount,
          balanceBefore: profile.pointsBalance,
          balanceAfter: updated.pointsBalance,
          correlationId: input.correlationId,
          idempotencyKey: input.idempotencyKey,
          note: input.note,
        },
        tx,
      );

      return updated;
    });
  }

  async debitPoints(input: DebitPointsInput): Promise<GroupMemberProfile> {
    validatePositiveAmount(input.amount);

    if (input.idempotencyKey) {
      const existing = await this.txRepo.findByIdempotencyKey(input.idempotencyKey);
      if (existing) {
        throw new DuplicateOperationError();
      }
    }

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(input.groupJid, input.userJid, tx);

      // Atomic conditional update: only succeeds if pointsBalance >= amount
      const result = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, pointsBalance: { gte: input.amount } },
        data: { pointsBalance: { decrement: input.amount } },
      });

      if (result.count === 0) {
        throw new InsufficientPointsError();
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({
        where: { id: profile.id },
      });

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid: input.groupJid,
          userJid: input.userJid,
          actorJid: input.actorJid,
          targetUserJid: input.targetUserJid,
          asset: MemberTransactionAsset.POINT,
          type: MemberTransactionType[input.type],
          amount: -input.amount,
          balanceBefore: profile.pointsBalance,
          balanceAfter: updated.pointsBalance,
          correlationId: input.correlationId,
          idempotencyKey: input.idempotencyKey,
          note: input.note,
        },
        tx,
      );

      return updated;
    });
  }

  async setPoints(input: SetPointsInput): Promise<GroupMemberProfile> {
    validateNonNegativeAmount(input.amount);

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(input.groupJid, input.userJid, tx);

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: { pointsBalance: input.amount },
      });

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid: input.groupJid,
          userJid: input.userJid,
          actorJid: input.actorJid,
          asset: MemberTransactionAsset.POINT,
          type: MemberTransactionType.SUPER_OWNER_SET,
          amount: input.amount,
          balanceBefore: profile.pointsBalance,
          balanceAfter: updated.pointsBalance,
          note: input.note,
        },
        tx,
      );

      return updated;
    });
  }
}
