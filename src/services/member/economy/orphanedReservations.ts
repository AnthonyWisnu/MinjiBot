import { MemberTransactionAsset, MemberTransactionType, type GroupMemberTransaction } from "@prisma/client";
import { logger } from "../../../config/logger";
import type { prisma } from "../../../repositories/prismaClient";
import { lockMemberProfilesInTx } from "../../rpg/economy/concurrencyLock.helper";
import { EconomyGameStats } from "./economyGameStats";

export abstract class OrphanedReservations extends EconomyGameStats {
  async reconcileOrphanedReservations(olderThanMinutes = 15): Promise<number> {
    const cutoff = new Date(Date.now() - olderThanMinutes * 60 * 1000);

    const prismaClient = this.db as unknown as {
      groupMemberTransaction?: {
        findMany: (args: Record<string, unknown>) => Promise<GroupMemberTransaction[]>;
      };
    };
    if (!prismaClient.groupMemberTransaction) {
      return 0;
    }

    const reserveTxs = await prismaClient.groupMemberTransaction.findMany({
      where: {
        asset: MemberTransactionAsset.LIMIT,
        type: MemberTransactionType.FEATURE_RESERVE,
        correlationId: { not: null },
        createdAt: { lt: cutoff },
      },
      orderBy: { createdAt: "asc" },
    });

    if (reserveTxs.length === 0) {
      return 0;
    }

    const correlationIds = Array.from(
      new Set(reserveTxs.map((t) => t.correlationId).filter((id): id is string => Boolean(id))),
    );

    const settledTxs = await prismaClient.groupMemberTransaction.findMany({
      where: {
        correlationId: { in: correlationIds },
        type: {
          in: [MemberTransactionType.FEATURE_CONSUME, MemberTransactionType.FEATURE_REFUND],
        },
      },
      select: { correlationId: true },
    });

    const settledSet = new Set(
      settledTxs.map((t) => t.correlationId).filter((id): id is string => Boolean(id)),
    );
    const orphanTxs = reserveTxs.filter((t) =>
      Boolean(t.correlationId && !settledSet.has(t.correlationId)),
    );

    let recoveredCount = 0;
    for (const orphan of orphanTxs) {
      if (!orphan.correlationId) continue;
      const correlationId = orphan.correlationId;

      try {
        await this.db.$transaction(async (tx) => {
          const rawTx = tx as unknown as typeof prisma;
          const existingRefund = await rawTx.groupMemberTransaction.findUnique({
            where: { idempotencyKey: `orphan-refund:${correlationId}` },
          });
          if (existingRefund) {
            return;
          }

          await lockMemberProfilesInTx(tx, orphan.groupJid, orphan.userJid);
          const profile = await rawTx.groupMemberProfile.findUnique({
            where: { id: orphan.profileId },
          });
          if (!profile) {
            return;
          }

          const requestedAmount = Math.abs(Number(orphan.amount));
          const refundAmount = Math.min(profile.reservedLimit, requestedAmount);
          if (refundAmount <= 0) {
            return;
          }
          const updated = await rawTx.groupMemberProfile.update({
            where: { id: profile.id },
            data: {
              reservedLimit: { decrement: refundAmount },
              limitBalance: { increment: refundAmount },
            },
          });

          await this.txRepo.create(
            {
              profileId: profile.id,
              groupJid: orphan.groupJid,
              userJid: orphan.userJid,
              asset: MemberTransactionAsset.LIMIT,
              type: MemberTransactionType.FEATURE_REFUND,
              amount: refundAmount,
              balanceBefore: profile.reservedLimit,
              balanceAfter: updated.reservedLimit,
              feature: orphan.feature ?? undefined,
              correlationId,
              idempotencyKey: `orphan-refund:${correlationId}`,
              note: `Orphan reservation recovery (${String(olderThanMinutes)}m timeout)`,
            },
            tx,
          );

          recoveredCount++;
        });
      } catch (err: unknown) {
        logger.error(
          { err, correlationId: orphan.correlationId, profileId: orphan.profileId },
          "Failed to reconcile orphaned limit reservation",
        );
      }
    }

    return recoveredCount;
  }
}
