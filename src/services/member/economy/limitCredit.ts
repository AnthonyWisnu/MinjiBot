import { MemberTransactionAsset, MemberTransactionType, type GroupMemberProfile } from "@prisma/client";
import { DuplicateOperationError, InvalidAmountError, type CreditLimitInput } from "../../../types/memberEconomy";
import { MAX_SAFE_ECONOMY_INT, validatePositiveAmount } from "./economyRules";
import { Points } from "./points";

export abstract class LimitCredit extends Points {
  async creditLimit(input: CreditLimitInput): Promise<GroupMemberProfile> {
    validatePositiveAmount(input.amount);

    if (input.idempotencyKey) {
      const existing = await this.txRepo.findByIdempotencyKey(input.idempotencyKey);
      if (existing) {
        throw new DuplicateOperationError();
      }
    }

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(input.groupJid, input.userJid, tx);

      if (profile.limitBalance + input.amount > MAX_SAFE_ECONOMY_INT) {
        throw new InvalidAmountError(
          `Saldo limit melebihi batas maksimum (${MAX_SAFE_ECONOMY_INT.toLocaleString("id-ID")})`,
        );
      }

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          limitBalance: { increment: input.amount },
          totalLimitsEarned: { increment: input.amount },
        },
      });

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid: input.groupJid,
          userJid: input.userJid,
          actorJid: input.actorJid,
          targetUserJid: input.targetUserJid,
          asset: MemberTransactionAsset.LIMIT,
          type: MemberTransactionType[input.type],
          amount: input.amount,
          balanceBefore: profile.limitBalance,
          balanceAfter: updated.limitBalance,
          correlationId: input.correlationId,
          idempotencyKey: input.idempotencyKey,
          note: input.note,
        },
        tx,
      );

      return updated;
    });
  }
}
