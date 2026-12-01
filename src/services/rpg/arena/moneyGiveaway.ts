import { applyIncomePolicyInTx } from "../economy/incomePolicy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertEligibleForP2pEconomy } from "../economy/p2pSecurity.guard";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { clampMoneyCredit, formatRemainingDuration, formatRupiah } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { getRemainingCooldownMs, serializeRpgState, withDonatedAdded, withUpdatedCooldown } from "../rpgState";
import {
  DANA_KAGET_MIN_AMOUNT,
  DANA_KAGET_MAX_AMOUNT,
  DANA_KAGET_MIN_QUOTA,
  DANA_KAGET_MAX_QUOTA,
  DANA_KAGET_TTL_MS,
} from "./arena.constants";
import type { ActiveDanaKaget, DanaKagetClaimResult } from "./arena.types";
import { LotteryState } from "./lotteryState";

const GIVEAWAY_SEND_COOLDOWN_MS = 30 * 60 * 1000;

export abstract class MoneyGiveaway extends LotteryState {
  // ======================== 1. DANA KAGET, POIN KAGET & TRAKTIR ========================

  async createDanaKaget(
    groupJid: string,
    creatorJid: string,
    totalAmount: bigint,
    quota: number,
    nowMs = Date.now(),
  ): Promise<ActiveDanaKaget> {
    return this.runDropOperation(groupJid, async () => {
      await this.refundExpiredDropsLocked(groupJid, nowMs);
      const normCreator = normalizeUserJid(creatorJid);
      if (totalAmount < DANA_KAGET_MIN_AMOUNT || totalAmount > DANA_KAGET_MAX_AMOUNT) {
        throw new AppUserError(
          `Nominal Dana Kaget harus antara ${formatRupiah(DANA_KAGET_MIN_AMOUNT)} sampai ${formatRupiah(DANA_KAGET_MAX_AMOUNT)}.`,
        );
      }
      if (
        !Number.isInteger(quota) ||
        quota < DANA_KAGET_MIN_QUOTA ||
        quota > DANA_KAGET_MAX_QUOTA
      ) {
        throw new AppUserError(
          `Kuota penerima Dana Kaget harus antara ${String(DANA_KAGET_MIN_QUOTA)} sampai ${String(DANA_KAGET_MAX_QUOTA)} orang.`,
        );
      }

      const existing = this.danaDrops.get(groupJid);
      if (existing && existing.remainingQuota > 0 && existing.expiresAt > nowMs) {
        throw new AppUserError(
          `Masih ada Dana Kaget aktif di grup ini (sisa ${String(existing.remainingQuota)} slot). Ketik *.ambilkaget* dulu!`,
        );
      }

      const correlationId = generateCorrelationId();
      const drop: ActiveDanaKaget = {
        groupJid,
        creatorJid: normCreator,
        totalAmount,
        remainingAmount: totalAmount,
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
        if (profile.moneyBalance < totalAmount) {
          throw new AppUserError(
            `Dompetmu kurang! Butuh ${formatRupiah(totalAmount)}, dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
          );
        }

        const state0 = assertEligibleForP2pEconomy(profile, nowMs);
        const cdRem = getRemainingCooldownMs(state0, "danakaget_send", GIVEAWAY_SEND_COOLDOWN_MS, nowMs);
        if (cdRem > 0) {
          throw new AppUserError(`Tunggu *${formatRemainingDuration(cdRem)}* sebelum membuat Dana Kaget lagi.`);
        }
        const nextState = withUpdatedCooldown(withDonatedAdded(state0, totalAmount), "danakaget_send", nowMs);
        const debitRes = await tx.groupMemberProfile.updateMany({
          where: { id: profile.id, moneyBalance: { gte: totalAmount } },
          data: {
            moneyBalance: { decrement: totalAmount },
            experience: { increment: 24 },
            rpgState: serializeRpgState(nextState),
          },
        });
        if (debitRes.count === 0) {
          throw new AppUserError("Saldo dompet tidak mencukupi saat membuat Dana Kaget.");
        }

        const updated = await tx.groupMemberProfile.findUniqueOrThrow({
          where: { id: profile.id },
        });
        await this.txRepo.create(
          {
            profileId: profile.id,
            groupJid,
            userJid: normCreator,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.GIFT_SENT,
            amount: -totalAmount,
            balanceBefore: profile.moneyBalance,
            balanceAfter: updated.moneyBalance,
            correlationId,
            note: `danakaget_create_q${String(quota)}`,
          },
          tx,
        );
        return this.writeDropsInTx(tx, groupJid, drop, this.poinDrops.get(groupJid) ?? null);
      });

      this.danaDrops.set(groupJid, drop);
      if (!persisted) await this.persistDropsState(groupJid);
      return drop;
    });
  }

  async claimDanaKaget(
    groupJid: string,
    claimerJid: string,
    nowMs = Date.now(),
  ): Promise<DanaKagetClaimResult> {
    return this.runDropOperation(groupJid, async () => {
      await this.refundExpiredDropsLocked(groupJid, nowMs);
      const normClaimer = normalizeUserJid(claimerJid);
      const drop = this.danaDrops.get(groupJid);
      if (!drop || drop.remainingQuota <= 0 || drop.expiresAt <= nowMs) {
        this.danaDrops.delete(groupJid);
        throw new AppUserError(
          "Belum ada Dana Kaget aktif di grup ini. Buat dengan *.danakaget <uang> <kuota>*!",
        );
      }
      if (drop.creatorJid === normClaimer) {
        throw new AppUserError("Pembuat Dana Kaget tidak bisa mengambil ampaonya sendiri!");
      }
      if (drop.claimedBy.has(normClaimer)) {
        throw new AppUserError("Kamu sudah kebagian Dana Kaget ini! Sisakan untuk yang lain.");
      }

      const slice = this.computeRandomBigIntSlice(
        drop.remainingAmount,
        drop.remainingQuota,
        1_000n,
      );
      const nextDrop = {
        ...drop,
        remainingAmount: drop.remainingAmount - slice,
        remainingQuota: drop.remainingQuota - 1,
        claimedBy: new Map(drop.claimedBy).set(normClaimer, slice),
      };
      const finished = nextDrop.remainingQuota <= 0;

      const correlationId = generateCorrelationId();
      const xpGained = applyGroupXpEvent(groupJid, 12, nowMs);

      const { updated, persisted } = await this.db.$transaction(async (tx) => {
        await this.checkDropsInTx(tx, groupJid);
        await lockMemberProfilesInTx(tx, groupJid, normClaimer);
        const profile = await this.profileRepo.findOrCreate(groupJid, normClaimer, tx);
        assertEligibleForP2pEconomy(profile, nowMs);
        const credit = clampMoneyCredit(profile.moneyBalance, slice);
        if (credit !== slice) {
          throw new AppUserError("Saldo dompet terlalu penuh untuk menerima Dana Kaget.");
        }
        const saved = await tx.groupMemberProfile.update({
          where: { id: profile.id },
          data: {
            moneyBalance: { increment: credit },
            totalMoneyEarned: { increment: credit },
            experience: { increment: xpGained },
          },
        });
        await this.txRepo.create(
          {
            profileId: profile.id,
            groupJid,
            userJid: normClaimer,
            actorJid: drop.creatorJid,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.GIFT_RECEIVED,
            amount: credit,
            balanceBefore: profile.moneyBalance,
            balanceAfter: saved.moneyBalance,
            correlationId,
            note: "danakaget_claim",
          },
          tx,
        );
        const updated = await applyIncomePolicyInTx({
          tx,
          profile: saved,
          grossIncome: credit,
          correlationId,
          txRepo: this.txRepo,
          now: new Date(nowMs),
        });
        const persisted = await this.writeDropsInTx(
          tx,
          groupJid,
          finished ? null : nextDrop,
          this.poinDrops.get(groupJid) ?? null,
        );
        return { updated, persisted };
      });

      if (finished) this.danaDrops.delete(groupJid);
      else this.danaDrops.set(groupJid, nextDrop);
      if (!persisted) await this.persistDropsState(groupJid);

      return {
        creatorJid: drop.creatorJid,
        amountWon: slice,
        remainingAmount: nextDrop.remainingAmount,
        remainingQuota: nextDrop.remainingQuota,
        totalQuota: drop.totalQuota,
        finished,
        xpGained,
        currentMoney: updated.moneyBalance,
      };
    });
  }

  protected computeRandomBigIntSlice(
    remaining: bigint,
    remainingQuota: number,
    minUnit: bigint,
  ): bigint {
    if (remainingQuota <= 1) return remaining;
    const reserve = minUnit * BigInt(remainingQuota - 1);
    const maxAllowed = remaining - reserve;
    if (maxAllowed <= minUnit) return minUnit;

    const avg = remaining / BigInt(remainingQuota);
    const low = avg / 3n > minUnit ? avg / 3n : minUnit;
    const highCandidate = (avg * 17n) / 10n;
    const high = highCandidate < maxAllowed ? highCandidate : maxAllowed;
    if (high <= low) return low;

    // Random percentage 0..1000 between low and high using BigInt-safe math
    const pct = BigInt(this.random.intBetween(0, 1000));
    const raw = low + ((high - low) * pct) / 1000n;
    // Round to nearest 1.000 Rp for clean display
    const rounded = (raw / 1_000n) * 1_000n;
    return rounded < minUnit ? minUnit : rounded > maxAllowed ? maxAllowed : rounded;
  }
}
