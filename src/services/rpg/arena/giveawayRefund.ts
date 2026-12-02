import { MemberTransactionAsset, MemberTransactionType, Prisma } from "@prisma/client";
import { logger } from "../../../config/logger";
import { AppUserError } from "../../../errors/appUserError";
import { clampMoneyCredit } from "../../../utils/currency";
import { generateCorrelationId, MAX_SAFE_ECONOMY_INT } from "../../member/memberEconomy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { parseRpgState, serializeRpgState } from "../rpgState";
import type { ArenaTx } from "./arena.ports";
import { ArenaState } from "./arenaState";

export abstract class GiveawayRefund extends ArenaState {
  refundExpiredDropsForGroup(groupJid: string, nowMs = Date.now()) {
    return this.runDropOperation(groupJid, () => this.refundExpiredDropsLocked(groupJid, nowMs));
  }

  protected async refundDanaAmountToCreatorInTx(
    tx: ArenaTx,
    groupJid: string,
    creatorJid: string,
    amount: bigint,
    input: { idempotencyKey: string; note: string; allowClamp?: boolean },
  ): Promise<bigint> {
    if (amount <= 0n) return 0n;
    const correlationId = generateCorrelationId();
    await lockMemberProfilesInTx(tx, groupJid, creatorJid);
    const creator = await this.profileRepo.findOrCreate(groupJid, creatorJid, tx);
    const refundCredit = clampMoneyCredit(creator.moneyBalance, amount);
    if (!input.allowClamp && refundCredit < amount) {
      throw new AppUserError("Saldo pembuat terlalu penuh untuk menerima refund Dana Kaget.");
    }
    if (refundCredit <= 0n) return 0n;

    const state = parseRpgState(creator.rpgState);
    const donated = BigInt(state.totalDonated);
    const remainingDonated = donated > refundCredit ? donated - refundCredit : 0n;
    const saved = await tx.groupMemberProfile.update({
      where: { id: creator.id },
      data: {
        moneyBalance: { increment: refundCredit },
        rpgState: serializeRpgState({
          ...state,
          totalDonated: remainingDonated.toString(),
        }),
      },
    });
    await this.txRepo.create(
      {
        profileId: creator.id,
        groupJid,
        userJid: creatorJid,
        asset: MemberTransactionAsset.MONEY,
        type: MemberTransactionType.CORRECTION,
        amount: refundCredit,
        balanceBefore: creator.moneyBalance,
        balanceAfter: saved.moneyBalance,
        correlationId,
        idempotencyKey: input.idempotencyKey,
        note: input.note,
      },
      tx,
    );
    return refundCredit;
  }

  protected async refundExpiredDropsLocked(groupJid: string, nowMs: number) {
    await this.hydrateDropsState(groupJid);
    let moneyRefunded = 0n;
    let pointsRefunded = 0;

    const dana = this.danaDrops.get(groupJid);
    if (
      dana &&
      (dana.expiresAt <= nowMs || dana.remainingQuota <= 0 || dana.remainingAmount <= 0n)
    ) {
      const idempotencyKey = `refund:danakaget:${groupJid}:${String(dana.createdAt)}`;
      const alreadyRefunded = this.txRepo.findByIdempotencyKey
        ? await this.txRepo.findByIdempotencyKey(idempotencyKey)
        : null;
      const outcome = await this.db.$transaction(async (tx) => {
        await this.checkDropsInTx(tx, groupJid);
        const amount =
          dana.remainingAmount > 0n && !alreadyRefunded
            ? await this.refundDanaAmountToCreatorInTx(
                tx,
                groupJid,
                dana.creatorJid,
                dana.remainingAmount,
                { idempotencyKey, note: "danakaget_expired_refund", allowClamp: false },
              )
            : 0n;
        const persisted = await this.writeDropsInTx(
          tx,
          groupJid,
          null,
          this.poinDrops.get(groupJid) ?? null,
        );
        return { amount, persisted };
      });
      moneyRefunded = outcome.amount;
      this.danaDrops.delete(groupJid);
      if (!outcome.persisted) await this.persistDropsState(groupJid);
    }

    const poin = this.poinDrops.get(groupJid);
    if (
      poin &&
      (poin.expiresAt <= nowMs || poin.remainingQuota <= 0 || poin.remainingPoints <= 0)
    ) {
      const idempotencyKey = `refund:poinkaget:${groupJid}:${String(poin.createdAt)}`;
      const alreadyRefunded = this.txRepo.findByIdempotencyKey
        ? await this.txRepo.findByIdempotencyKey(idempotencyKey)
        : null;
      const outcome = await this.db.$transaction(async (tx) => {
        await this.checkDropsInTx(tx, groupJid);
        let amount = 0;
        if (poin.remainingPoints > 0 && !alreadyRefunded) {
          const correlationId = generateCorrelationId();
          await lockMemberProfilesInTx(tx, groupJid, poin.creatorJid);
          const creator = await this.profileRepo.findOrCreate(groupJid, poin.creatorJid, tx);
          const safeRefund = Math.min(
            poin.remainingPoints,
            Math.max(0, MAX_SAFE_ECONOMY_INT - creator.pointsBalance),
          );
          if (safeRefund < poin.remainingPoints) {
            throw new AppUserError("Saldo pembuat terlalu penuh untuk menerima refund Poin Kaget.");
          }
          if (safeRefund > 0) {
            const saved = await tx.groupMemberProfile.update({
              where: { id: creator.id },
              data: { pointsBalance: { increment: safeRefund } },
            });
            await this.txRepo.create(
              {
                profileId: creator.id,
                groupJid,
                userJid: poin.creatorJid,
                asset: MemberTransactionAsset.POINT,
                type: MemberTransactionType.CORRECTION,
                amount: safeRefund,
                balanceBefore: creator.pointsBalance,
                balanceAfter: saved.pointsBalance,
                correlationId,
                idempotencyKey,
                note: "poinkaget_expired_refund",
              },
              tx,
            );
            amount = safeRefund;
          }
        }
        const persisted = await this.writeDropsInTx(
          tx,
          groupJid,
          this.danaDrops.get(groupJid) ?? null,
          null,
        );
        return { amount, persisted };
      });
      pointsRefunded = outcome.amount;
      this.poinDrops.delete(groupJid);
      if (!outcome.persisted) await this.persistDropsState(groupJid);
    }

    return { moneyRefunded, pointsRefunded };
  }

  async reconcileExpiredDropsAcrossGroups(
    nowMs = Date.now(),
  ): Promise<{ groupsChecked: number; refundedDrops: number }> {
    const groupJids = new Set<string>([...this.danaDrops.keys(), ...this.poinDrops.keys()]);

    if (this.db.tenantGroup?.findMany) {
      try {
        const rows = await this.db.tenantGroup.findMany({
          where: { groupEventState: { not: Prisma.DbNull } },
          select: { groupJid: true, groupEventState: true },
        });
        for (const row of rows) {
          const raw = row.groupEventState;
          if (raw && typeof raw === "object" && !Array.isArray(raw) && "drops" in raw) {
            groupJids.add(row.groupJid);
          }
        }
      } catch {
        // Fallback aman jika mock tenantGroup tidak mendukung filter findMany
      }
    }

    let refundedDrops = 0;
    for (const gJid of groupJids) {
      try {
        const res = await this.refundExpiredDropsForGroup(gJid, nowMs);
        if (res.moneyRefunded > 0n) refundedDrops += 1;
        if (res.pointsRefunded > 0) refundedDrops += 1;
      } catch (error) {
        logger.error({ err: error, groupJid: gJid }, "Gagal memproses refund giveaway grup");
      }
    }

    return { groupsChecked: groupJids.size, refundedDrops };
  }
}
