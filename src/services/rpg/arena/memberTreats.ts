import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertEligibleForP2pEconomy } from "../economy/p2pSecurity.guard";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { roleGuard } from "../../../guards/roleGuard";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { clampMoneyCredit, formatRemainingDuration, formatRupiah, minBigInt } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { toWibDateKey } from "../../../utils/wibDate";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import {
  getRemainingCooldownMs,
  getRemainingDailyGiveawayAllowance,
  parseRpgState,
  serializeRpgState,
  withDailyActivityUpdated,
  withDonatedAdded,
  withUpdatedCooldown,
} from "../rpgState";
import { TRAKTIR_MIN_AMOUNT, TRAKTIR_MAX_AMOUNT, TRAKTIR_MAX_RECIPIENTS } from "./arena.constants";
import type { TraktirResult } from "./arena.types";
import { PointGiveaway } from "./pointGiveaway";

const TRAKTIR_COOLDOWN_MS = 30 * 60 * 1000;

export abstract class MemberTreats extends PointGiveaway {
  async treatActiveMembers(
    groupJid: string,
    senderJid: string,
    totalAmount: bigint,
    nowMs = Date.now(),
  ): Promise<TraktirResult> {
    const normSender = normalizeUserJid(senderJid);
    if (totalAmount < TRAKTIR_MIN_AMOUNT || totalAmount > TRAKTIR_MAX_AMOUNT) {
      throw new AppUserError(
        `Nominal traktir harus antara ${formatRupiah(TRAKTIR_MIN_AMOUNT)} sampai ${formatRupiah(TRAKTIR_MAX_AMOUNT)}.`,
      );
    }

    const candidates = await this.profileRepo.listRecentActiveProfiles(
      groupJid,
      normSender,
      TRAKTIR_MAX_RECIPIENTS + 5,
    );
    const recipients = candidates
      .filter((p) => !roleGuard.isSuperOwner(p.userJid))
      .slice(0, TRAKTIR_MAX_RECIPIENTS);

    if (recipients.length === 0) {
      throw new AppUserError(
        "Belum ada member aktif lain di grup untuk ditraktir. Ajak temanmu ngobrol dulu!",
      );
    }

    const shareEach = totalAmount / BigInt(recipients.length);
    if (shareEach <= 0n) {
      throw new AppUserError("Nominal traktir terlalu kecil untuk dibagi rata.");
    }
    const totalSpent = shareEach * BigInt(recipients.length);
    const xpGained = applyGroupXpEvent(groupJid, 30);
    const correlationId = generateCorrelationId();

    const senderAfter = await this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(
        tx,
        groupJid,
        normSender,
        ...recipients.map(({ userJid }) => userJid),
      );
      const sender = await this.profileRepo.findOrCreate(groupJid, normSender, tx);
      if (sender.moneyBalance < totalSpent) {
        throw new AppUserError(
          `Dompetmu kurang untuk traktir ${formatRupiah(totalSpent)} (dompet: ${formatRupiah(sender.moneyBalance)}).`,
        );
      }

      const senderState0 = assertEligibleForP2pEconomy(sender, nowMs);
      const cdRem = getRemainingCooldownMs(senderState0, "traktir_send", TRAKTIR_COOLDOWN_MS, nowMs);
      if (cdRem > 0) {
        throw new AppUserError(`Tunggu *${formatRemainingDuration(cdRem)}* sebelum mentraktir lagi.`);
      }
      const nextState = withUpdatedCooldown(senderState0, "traktir_send", nowMs);
      const debitRes = await tx.groupMemberProfile.updateMany({
        where: { id: sender.id, moneyBalance: { gte: totalSpent } },
        data: {
          moneyBalance: { decrement: totalSpent },
          experience: { increment: xpGained },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (debitRes.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup saat memproses traktiran.");
      }
      const updatedSender = await tx.groupMemberProfile.findUniqueOrThrow({
        where: { id: sender.id },
      });

      await this.txRepo.create(
        {
          profileId: sender.id,
          groupJid,
          userJid: normSender,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.GIFT_SENT,
          amount: -totalSpent,
          balanceBefore: sender.moneyBalance,
          balanceAfter: updatedSender.moneyBalance,
          correlationId,
          note: `traktir_${String(recipients.length)}org`,
        },
        tx,
      );

      const todayKey = toWibDateKey(new Date(nowMs));
      let actualSpent = 0n;
      const rewardedJids: string[] = [];
      for (const rec of recipients) {
        const freshRec = await this.profileRepo.findOrCreate(groupJid, rec.userJid, tx);
        const recState = parseRpgState(freshRec.rpgState);
        const allowance = getRemainingDailyGiveawayAllowance(recState, todayKey);
        const cappedShare = minBigInt(shareEach, allowance);
        if (cappedShare <= 0n) continue;
        const credit = clampMoneyCredit(freshRec.moneyBalance, cappedShare);
        if (credit <= 0n) continue;
        const nextRecState = withDailyActivityUpdated(recState, todayKey, {
          giveawayReceivedDelta: credit,
        });
        const updatedRec = await tx.groupMemberProfile.update({
          where: { id: freshRec.id },
          data: {
            moneyBalance: { increment: credit },
            totalMoneyEarned: { increment: credit },
            rpgState: serializeRpgState(nextRecState),
          },
        });
        await this.txRepo.create(
          {
            profileId: freshRec.id,
            groupJid,
            userJid: freshRec.userJid,
            actorJid: normSender,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.GIFT_RECEIVED,
            amount: credit,
            balanceBefore: freshRec.moneyBalance,
            balanceAfter: updatedRec.moneyBalance,
            correlationId,
            note: "traktir_receive",
          },
          tx,
        );
        actualSpent += credit;
        rewardedJids.push(freshRec.userJid);
      }

      if (rewardedJids.length === 0) {
        throw new AppUserError(
          "Semua calon penerima traktiran sudah mencapai batas penerimaan giveaway harian (Rp 5 Jt/hari WIB).",
        );
      }
      const unspentRefund = totalSpent - actualSpent;
      const donatedState = withDonatedAdded(nextState, actualSpent);
      await tx.groupMemberProfile.update({
        where: { id: sender.id },
        data: {
          ...(unspentRefund > 0n ? { moneyBalance: { increment: unspentRefund } } : {}),
          rpgState: serializeRpgState(donatedState),
        },
      });

      return {
        moneyAfter: updatedSender.moneyBalance + unspentRefund,
        actualSpent,
        rewardedJids,
      };
    });

    return {
      totalSpent: senderAfter.actualSpent,
      shareEach:
        senderAfter.rewardedJids.length > 0
          ? senderAfter.actualSpent / BigInt(senderAfter.rewardedJids.length)
          : shareEach,
      recipients: senderAfter.rewardedJids,
      xpGained,
      currentMoney: senderAfter.moneyAfter,
    };
  }
}
