import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertEligibleForP2pEconomy } from "../economy/p2pSecurity.guard";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { roleGuard } from "../../../guards/roleGuard";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { clampMoneyCredit, formatRemainingDuration, formatRupiah } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { getRemainingCooldownMs, serializeRpgState, withDonatedAdded, withUpdatedCooldown } from "../rpgState";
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
      const nextState = withUpdatedCooldown(withDonatedAdded(senderState0, totalSpent), "traktir_send", nowMs);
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

      for (const rec of recipients) {
        const freshRec = await this.profileRepo.findOrCreate(groupJid, rec.userJid, tx);
        const credit = clampMoneyCredit(freshRec.moneyBalance, shareEach);
        if (credit !== shareEach) {
          throw new AppUserError(
            "Saldo salah satu penerima terlalu penuh untuk menerima traktiran.",
          );
        }
        const updatedRec = await tx.groupMemberProfile.update({
          where: { id: freshRec.id },
          data: {
            moneyBalance: { increment: credit },
            totalMoneyEarned: { increment: credit },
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
      }

      return updatedSender;
    });

    return {
      totalSpent,
      shareEach,
      recipients: recipients.map((r) => r.userJid),
      xpGained,
      currentMoney: senderAfter.moneyBalance,
    };
  }
}
