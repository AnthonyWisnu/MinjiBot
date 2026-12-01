import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertEligibleForP2pEconomy } from "../economy/p2pSecurity.guard";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { formatRemainingDuration } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { generateCorrelationId, MAX_SAFE_ECONOMY_INT } from "../../member/memberEconomy.service";
import { getRemainingCooldownMs, serializeRpgState, withUpdatedCooldown } from "../rpgState";
import {
  DANA_KAGET_MIN_QUOTA,
  DANA_KAGET_MAX_QUOTA,
  DANA_KAGET_TTL_MS,
  POIN_KAGET_MIN_AMOUNT,
  POIN_KAGET_MAX_AMOUNT,
} from "./arena.constants";
import type { ActivePoinKaget, PoinKagetClaimResult } from "./arena.types";
import { MoneyGiveaway } from "./moneyGiveaway";

const POINT_GIVEAWAY_COOLDOWN_MS = 30 * 60 * 1000;

export abstract class PointGiveaway extends MoneyGiveaway {
  async createPoinKaget(
    groupJid: string,
    creatorJid: string,
    totalPoints: number,
    quota: number,
    nowMs = Date.now(),
  ): Promise<ActivePoinKaget> {
    return this.runDropOperation(groupJid, async () => {
      await this.refundExpiredDropsLocked(groupJid, nowMs);
      const normCreator = normalizeUserJid(creatorJid);
      if (
        !Number.isInteger(totalPoints) ||
        totalPoints < POIN_KAGET_MIN_AMOUNT ||
        totalPoints > POIN_KAGET_MAX_AMOUNT
      ) {
        throw new AppUserError(
          `Jumlah Poin Kaget harus antara ${String(POIN_KAGET_MIN_AMOUNT)} sampai ${POIN_KAGET_MAX_AMOUNT.toLocaleString("id-ID")} Poin.`,
        );
      }
      if (
        !Number.isInteger(quota) ||
        quota < DANA_KAGET_MIN_QUOTA ||
        quota > DANA_KAGET_MAX_QUOTA
      ) {
        throw new AppUserError(
          `Kuota penerima Poin Kaget harus antara ${String(DANA_KAGET_MIN_QUOTA)} sampai ${String(DANA_KAGET_MAX_QUOTA)} orang.`,
        );
      }
      if (totalPoints < quota) {
        throw new AppUserError("Total poin harus minimal sama dengan jumlah kuota penerima.");
      }

      const existing = this.poinDrops.get(groupJid);
      if (existing && existing.remainingQuota > 0 && existing.expiresAt > nowMs) {
        throw new AppUserError(
          `Masih ada Poin Kaget aktif di grup ini (sisa ${String(existing.remainingQuota)} slot). Ketik *.ambilpoin*!`,
        );
      }

      const correlationId = generateCorrelationId();
      const drop: ActivePoinKaget = {
        groupJid,
        creatorJid: normCreator,
        totalPoints,
        remainingPoints: totalPoints,
        totalQuota: quota,
        remainingQuota: quota,
        claimedBy: new Map(),
        createdAt: nowMs,
        expiresAt: nowMs + DANA_KAGET_TTL_MS,
      };
      const persisted = await this.db.$transaction(async (tx) => {
        await this.checkDropsInTx(tx, groupJid);
        await lockMemberProfilesInTx(tx, groupJid, normCreator);
        const profile = await this.profileRepo.findOrCreate(groupJid, normCreator, tx);
        const state0 = assertEligibleForP2pEconomy(profile, nowMs);
        const cdRem = getRemainingCooldownMs(state0, "poinkaget_send", POINT_GIVEAWAY_COOLDOWN_MS, nowMs);
        if (cdRem > 0) {
          throw new AppUserError(`Tunggu *${formatRemainingDuration(cdRem)}* sebelum membuat Poin Kaget lagi.`);
        }
        if (profile.pointsBalance < totalPoints) {
          throw new AppUserError(
            `Poinmu tidak cukup! Butuh ${totalPoints.toLocaleString("id-ID")} Poin, saldomu: ${profile.pointsBalance.toLocaleString("id-ID")} Poin.`,
          );
        }

        const nextState = withUpdatedCooldown(state0, "poinkaget_send", nowMs);
        const debitRes = await tx.groupMemberProfile.updateMany({
          where: { id: profile.id, pointsBalance: { gte: totalPoints } },
          data: {
            pointsBalance: { decrement: totalPoints },
            experience: { increment: 18 },
            rpgState: serializeRpgState(nextState),
          },
        });
        if (debitRes.count === 0) {
          throw new AppUserError("Saldo poin tidak mencukupi saat membuat Poin Kaget.");
        }

        const updated = await tx.groupMemberProfile.findUniqueOrThrow({
          where: { id: profile.id },
        });
        await this.txRepo.create(
          {
            profileId: profile.id,
            groupJid,
            userJid: normCreator,
            asset: MemberTransactionAsset.POINT,
            type: MemberTransactionType.GIFT_SENT,
            amount: -totalPoints,
            balanceBefore: profile.pointsBalance,
            balanceAfter: updated.pointsBalance,
            correlationId,
            note: `poinkaget_create_q${String(quota)}`,
          },
          tx,
        );
        return this.writeDropsInTx(tx, groupJid, this.danaDrops.get(groupJid) ?? null, drop);
      });

      this.poinDrops.set(groupJid, drop);
      if (!persisted) await this.persistDropsState(groupJid);
      return drop;
    });
  }

  async claimPoinKaget(
    groupJid: string,
    claimerJid: string,
    nowMs = Date.now(),
  ): Promise<PoinKagetClaimResult> {
    return this.runDropOperation(groupJid, async () => {
      await this.refundExpiredDropsLocked(groupJid, nowMs);
      const normClaimer = normalizeUserJid(claimerJid);
      const drop = this.poinDrops.get(groupJid);
      if (!drop || drop.remainingQuota <= 0 || drop.expiresAt <= nowMs) {
        this.poinDrops.delete(groupJid);
        throw new AppUserError(
          "Belum ada Poin Kaget aktif di grup ini. Buat dengan *.poinkaget <poin> <kuota>*!",
        );
      }
      if (drop.creatorJid === normClaimer) {
        throw new AppUserError("Pembuat Poin Kaget tidak bisa mengambil bagiannya sendiri!");
      }
      if (drop.claimedBy.has(normClaimer)) {
        throw new AppUserError("Kamu sudah mengambil Poin Kaget ronde ini!");
      }

      const slice = this.computeRandomIntSlice(drop.remainingPoints, drop.remainingQuota);
      const nextDrop = {
        ...drop,
        remainingPoints: drop.remainingPoints - slice,
        remainingQuota: drop.remainingQuota - 1,
        claimedBy: new Map(drop.claimedBy).set(normClaimer, slice),
      };
      const finished = nextDrop.remainingQuota <= 0;

      const correlationId = generateCorrelationId();
      const xpGained = applyGroupXpEvent(groupJid, 9, nowMs);

      const { updated, persisted } = await this.db.$transaction(async (tx) => {
        await this.checkDropsInTx(tx, groupJid);
        await lockMemberProfilesInTx(tx, groupJid, normClaimer);
        const profile = await this.profileRepo.findOrCreate(groupJid, normClaimer, tx);
        assertEligibleForP2pEconomy(profile, nowMs);
        const available =
          MAX_SAFE_ECONOMY_INT - Math.max(profile.pointsBalance, profile.totalPointsEarned);
        const safeGain = Math.min(slice, Math.max(0, available));
        if (safeGain !== slice) {
          throw new AppUserError("Saldo poin terlalu penuh untuk menerima Poin Kaget.");
        }
        const saved = await tx.groupMemberProfile.update({
          where: { id: profile.id },
          data: {
            pointsBalance: { increment: safeGain },
            totalPointsEarned: { increment: safeGain },
            experience: { increment: xpGained },
          },
        });
        await this.txRepo.create(
          {
            profileId: profile.id,
            groupJid,
            userJid: normClaimer,
            actorJid: drop.creatorJid,
            asset: MemberTransactionAsset.POINT,
            type: MemberTransactionType.GIFT_RECEIVED,
            amount: safeGain,
            balanceBefore: profile.pointsBalance,
            balanceAfter: saved.pointsBalance,
            correlationId,
            note: "poinkaget_claim",
          },
          tx,
        );
        const updated = saved;
        const persisted = await this.writeDropsInTx(
          tx,
          groupJid,
          this.danaDrops.get(groupJid) ?? null,
          finished ? null : nextDrop,
        );
        return { updated, persisted };
      });

      if (finished) this.poinDrops.delete(groupJid);
      else this.poinDrops.set(groupJid, nextDrop);
      if (!persisted) await this.persistDropsState(groupJid);

      return {
        creatorJid: drop.creatorJid,
        pointsWon: slice,
        remainingPoints: nextDrop.remainingPoints,
        remainingQuota: nextDrop.remainingQuota,
        totalQuota: drop.totalQuota,
        finished,
        xpGained,
        currentPoints: updated.pointsBalance,
      };
    });
  }

  private computeRandomIntSlice(remaining: number, remainingQuota: number): number {
    if (remainingQuota <= 1) return remaining;
    const maxAllowed = remaining - (remainingQuota - 1);
    if (maxAllowed <= 1) return 1;
    const avg = Math.floor(remaining / remainingQuota);
    const low = Math.max(1, Math.floor(avg * 0.4));
    const high = Math.min(maxAllowed, Math.max(low, Math.ceil(avg * 1.6)));
    return this.random.intBetween(low, high);
  }
}
