import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { InsufficientMoneyError, InvalidAmountError } from "../../../types/memberEconomy";
import { formatRupiah, MAX_SAFE_MONEY_BIGINT } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { toWibDateKey } from "../../../utils/wibDate";
import { creditTreasuryInTx } from "../../rpg/autoWealthTax";
import { lockMemberProfilesInTx } from "../../rpg/economy/concurrencyLock.helper";
import { assertEligibleForP2pEconomy } from "../../rpg/economy/p2pSecurity.guard";
import { serializeRpgState, withDailyTransferOut } from "../../rpg/rpgState";
import { generateCorrelationId } from "../memberEconomy.service";
import { getDailyTransferOutCap } from "./wallet.constants";
import type { MoneyGiftOptions, MoneyGiftResult } from "./wallet.types";
import { BankOperations } from "./bankOperations";

export abstract class MoneyTransfer extends BankOperations {
  async transferMoney(
    groupJid: string,
    senderJid: string,
    targetJid: string,
    amount: bigint,
    now: Date = new Date(),
    options: MoneyGiftOptions = {},
  ): Promise<MoneyGiftResult> {
    this.assertPositiveSafeBigInt(amount);

    const normalizedSender = normalizeUserJid(senderJid);
    const normalizedTarget = normalizeUserJid(targetJid);
    const senderIds = [normalizedSender, ...(options.senderAltJids ?? []).map(normalizeUserJid)];
    if (!normalizedSender || !normalizedTarget || senderIds.includes(normalizedTarget)) {
      throw new InvalidAmountError("Tidak dapat mentransfer uang ke diri sendiri.");
    }
    if (!options.recipientIsMember) {
      throw new InvalidAmountError("Penerima harus menjadi anggota grup ini.");
    }

    const todayKey = toWibDateKey(now);
    const correlationId = generateCorrelationId();
    const fee = (amount * 5n) / 100n;
    const receivedAmount = amount - fee;

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, normalizedSender, normalizedTarget);
      const senderProfile = await this.profileRepo.findOrCreate(groupJid, normalizedSender, tx);
      const targetProfile = await this.profileRepo.findOrCreate(groupJid, normalizedTarget, tx);

      const senderState = assertEligibleForP2pEconomy(senderProfile, now.getTime());
      const sentToday =
        senderState.dailyTransferOut.dateKey === todayKey
          ? BigInt(senderState.dailyTransferOut.amount)
          : 0n;
      const dailyCap = getDailyTransferOutCap(senderProfile.level);
      if (sentToday + amount > dailyCap) {
        const remaining = dailyCap > sentToday ? dailyCap - sentToday : 0n;
        throw new InvalidAmountError(
          `Batas transfer keluar harianmu (${formatRupiah(dailyCap)}/hari WIB untuk Lv.${String(Math.max(1, senderProfile.level))}) tercapai! Sisa kuota transfer hari ini: ${formatRupiah(remaining)}.`,
        );
      }

      if (
        targetProfile.moneyBalance + receivedAmount > MAX_SAFE_MONEY_BIGINT ||
        targetProfile.totalMoneyEarned + receivedAmount > MAX_SAFE_MONEY_BIGINT
      ) {
        throw new InvalidAmountError("Dompet penerima sudah mencapai batas maksimal.");
      }

      const nextSenderState = withDailyTransferOut(senderState, todayKey, sentToday + amount);
      const debitResult = await tx.groupMemberProfile.updateMany({
        where: {
          id: senderProfile.id,
          moneyBalance: { gte: amount },
        },
        data: {
          moneyBalance: { decrement: amount },
          rpgState: serializeRpgState(nextSenderState),
        },
      });

      if (debitResult.count === 0) {
        throw new InsufficientMoneyError(
          `Uang di dompet tidak cukup. Saldo dompet kamu: ${formatRupiah(senderProfile.moneyBalance)}.`,
        );
      }

      const updatedSender = await tx.groupMemberProfile.findUniqueOrThrow({
        where: { id: senderProfile.id },
      });

      const updatedTarget = await tx.groupMemberProfile.update({
        where: { id: targetProfile.id },
        data: {
          moneyBalance: { increment: receivedAmount },
          totalMoneyEarned: { increment: receivedAmount },
        },
      });

      await this.txRepo.create(
        {
          profileId: senderProfile.id,
          groupJid,
          userJid: normalizedSender,
          actorJid: normalizedSender,
          targetUserJid: normalizedTarget,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.GIFT_SENT,
          amount: -receivedAmount,
          balanceBefore: senderProfile.moneyBalance,
          balanceAfter: senderProfile.moneyBalance - receivedAmount,
          correlationId,
        },
        tx,
      );

      await this.txRepo.create(
        {
          profileId: targetProfile.id,
          groupJid,
          userJid: normalizedTarget,
          actorJid: normalizedSender,
          targetUserJid: normalizedTarget,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.GIFT_RECEIVED,
          amount: receivedAmount,
          balanceBefore: targetProfile.moneyBalance,
          balanceAfter: updatedTarget.moneyBalance,
          correlationId,
        },
        tx,
      );

      if (fee > 0n) {
        if ((await creditTreasuryInTx(tx, groupJid, fee, true)) === null) {
          throw new InvalidAmountError("Kas grup tidak tersedia untuk menyelesaikan transfer.");
        }
        await this.txRepo.create(
          {
            profileId: senderProfile.id,
            groupJid,
            userJid: normalizedSender,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.TAX_DEBIT,
            amount: -fee,
            balanceBefore: senderProfile.moneyBalance - receivedAmount,
            balanceAfter: updatedSender.moneyBalance,
            correlationId,
            note: "transfer_fee",
          },
          tx,
        );
      }
      return {
        amount,
        receivedAmount,
        tax: fee,
        senderMoneyBalance: updatedSender.moneyBalance,
        targetMoneyBalance: updatedTarget.moneyBalance,
      };
    });
  }
}
