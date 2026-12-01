import { MemberTransactionAsset, MemberTransactionType, type GroupMemberProfile } from "@prisma/client";
import {
  InsufficientLimitError,
  InsufficientReservedLimitError,
  type ConsumeLimitInput,
  type RefundLimitInput,
  type ReserveLimitInput,
} from "../../../types/memberEconomy";
import { validatePositiveAmount } from "./economyRules";
import { lockMemberProfilesInTx } from "../../rpg/economy/concurrencyLock.helper";
import { LimitCredit } from "./limitCredit";

export abstract class LimitReservation extends LimitCredit {
  async reserveLimit(input: ReserveLimitInput): Promise<GroupMemberProfile> {
    validatePositiveAmount(input.amount);

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, input.groupJid, input.userJid);
      const profile = await this.profileRepo.findOrCreate(input.groupJid, input.userJid, tx);

      const result = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, limitBalance: { gte: input.amount } },
        data: {
          limitBalance: { decrement: input.amount },
          reservedLimit: { increment: input.amount },
        },
      });

      if (result.count === 0) {
        throw new InsufficientLimitError();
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
          asset: MemberTransactionAsset.LIMIT,
          type: MemberTransactionType.FEATURE_RESERVE,
          amount: input.amount,
          balanceBefore: profile.limitBalance,
          balanceAfter: updated.limitBalance,
          feature: input.feature,
          correlationId: input.correlationId,
        },
        tx,
      );

      return updated;
    });
  }

  async consumeLimit(input: ConsumeLimitInput): Promise<GroupMemberProfile> {
    validatePositiveAmount(input.amount);

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, input.groupJid, input.userJid);
      const profile = await this.profileRepo.findOrCreate(input.groupJid, input.userJid, tx);

      if (input.correlationId) {
        let existingTxs: { type: MemberTransactionType }[] = [];
        if (typeof this.txRepo.findByCorrelationId === "function") {
          existingTxs = await this.txRepo.findByCorrelationId(input.correlationId, tx);
        } else if (
          typeof (
            tx as unknown as {
              groupMemberTransaction?: {
                findMany: (args: unknown) => Promise<{ type: MemberTransactionType }[]>;
              };
            }
          ).groupMemberTransaction?.findMany === "function"
        ) {
          existingTxs = await (
            tx as unknown as {
              groupMemberTransaction: {
                findMany: (args: unknown) => Promise<{ type: MemberTransactionType }[]>;
              };
            }
          ).groupMemberTransaction.findMany({
            where: { correlationId: input.correlationId },
          });
        }

        if (existingTxs.length > 0) {
          const hasReserve = existingTxs.some(
            (t) => t.type === MemberTransactionType.FEATURE_RESERVE,
          );
          const hasConsume = existingTxs.some(
            (t) => t.type === MemberTransactionType.FEATURE_CONSUME,
          );
          const hasRefund = existingTxs.some(
            (t) => t.type === MemberTransactionType.FEATURE_REFUND,
          );

          if (!hasReserve) {
            throw new Error("Transaksi reservasi tidak ditemukan.");
          }
          if (hasConsume) {
            return profile;
          }
          if (hasRefund) {
            throw new Error("Limit sudah di-refund, tidak dapat dikonsumsi.");
          }
        }
      }

      const result = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, reservedLimit: { gte: input.amount } },
        data: { reservedLimit: { decrement: input.amount } },
      });

      if (result.count === 0) {
        throw new InsufficientReservedLimitError();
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
          asset: MemberTransactionAsset.LIMIT,
          type: MemberTransactionType.FEATURE_CONSUME,
          amount: input.amount,
          balanceBefore: profile.reservedLimit,
          balanceAfter: updated.reservedLimit,
          feature: input.feature,
          correlationId: input.correlationId,
        },
        tx,
      );

      return updated;
    });
  }

  async refundLimit(input: RefundLimitInput): Promise<GroupMemberProfile> {
    validatePositiveAmount(input.amount);

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, input.groupJid, input.userJid);
      const profile = await this.profileRepo.findOrCreate(input.groupJid, input.userJid, tx);

      if (input.correlationId) {
        let existingTxs: { type: MemberTransactionType }[] = [];
        if (typeof this.txRepo.findByCorrelationId === "function") {
          existingTxs = await this.txRepo.findByCorrelationId(input.correlationId, tx);
        } else if (
          typeof (
            tx as unknown as {
              groupMemberTransaction?: {
                findMany: (args: unknown) => Promise<{ type: MemberTransactionType }[]>;
              };
            }
          ).groupMemberTransaction?.findMany === "function"
        ) {
          existingTxs = await (
            tx as unknown as {
              groupMemberTransaction: {
                findMany: (args: unknown) => Promise<{ type: MemberTransactionType }[]>;
              };
            }
          ).groupMemberTransaction.findMany({
            where: { correlationId: input.correlationId },
          });
        }

        if (existingTxs.length > 0) {
          const hasReserve = existingTxs.some(
            (t) => t.type === MemberTransactionType.FEATURE_RESERVE,
          );
          const hasConsume = existingTxs.some(
            (t) => t.type === MemberTransactionType.FEATURE_CONSUME,
          );
          const hasRefund = existingTxs.some(
            (t) => t.type === MemberTransactionType.FEATURE_REFUND,
          );

          if (!hasReserve) {
            throw new Error("Transaksi reservasi tidak ditemukan.");
          }
          if (hasRefund) {
            return profile;
          }
          if (hasConsume) {
            return profile;
          }
        }
      }

      const result = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, reservedLimit: { gte: input.amount } },
        data: {
          reservedLimit: { decrement: input.amount },
          limitBalance: { increment: input.amount },
        },
      });

      if (result.count === 0) {
        throw new InsufficientReservedLimitError();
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
          asset: MemberTransactionAsset.LIMIT,
          type: MemberTransactionType.FEATURE_REFUND,
          amount: input.amount,
          balanceBefore: profile.reservedLimit,
          balanceAfter: updated.reservedLimit,
          feature: input.feature,
          correlationId: input.correlationId,
        },
        tx,
      );

      return updated;
    });
  }
}
