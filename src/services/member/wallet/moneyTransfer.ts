import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { InsufficientMoneyError, InvalidAmountError } from "../../../types/memberEconomy";
import { formatRupiah, MAX_SAFE_MONEY_BIGINT, minBigInt } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { toWibDateKey } from "../../../utils/wibDate";
import { creditTreasuryInTx } from "../../rpg/autoWealthTax";
import { lockMemberProfilesInTx } from "../../rpg/economy/concurrencyLock.helper";
import { applyIncomePolicyInTx } from "../../rpg/economy/incomePolicy.service";
import { assertPlayerFree } from "../../rpg/economy/playerStatus.guard";
import {
  assertActiveChatForP2pTransfer,
  assertEligibleForP2pEconomy,
  assertWealthTaxClearForP2p,
} from "../../rpg/economy/p2pSecurity.guard";
import { evaluateMoneyTransferPolicy } from "../../rpg/economy/p2pTransferPolicy";
import { serializeRpgState } from "../../rpg/rpgState";
import { resolveEffectiveLevel } from "../level.service";
import { generateCorrelationId } from "../memberEconomy.service";
import { TRANSFER_MIN_MESSAGES } from "./wallet.constants";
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
    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, normalizedSender, normalizedTarget);
      const senderProfile = await this.profileRepo.findOrCreate(groupJid, normalizedSender, tx);
      const targetProfile = await this.profileRepo.findOrCreate(groupJid, normalizedTarget, tx);

      const senderState = assertEligibleForP2pEconomy(senderProfile, nowMs);
      assertPlayerFree(senderState, nowMs, "melakukan transfer uang");
      assertWealthTaxClearForP2p(senderState, "Akun pengirim");
      assertActiveChatForP2pTransfer(senderProfile, TRANSFER_MIN_MESSAGES, "Pengirim");

      const targetState = assertEligibleForP2pEconomy(targetProfile, nowMs);
      assertWealthTaxClearForP2p(targetState, "Akun penerima");
      assertActiveChatForP2pTransfer(targetProfile, TRANSFER_MIN_MESSAGES, "Penerima");

      const senderLevel = resolveEffectiveLevel(senderProfile);
      const targetLevel = resolveEffectiveLevel(targetProfile);
      const policy = evaluateMoneyTransferPolicy({
        senderTransferOut: senderState.dailyTransferOut,
        targetTransferIn: targetState.dailyTransferIn,
        targetKey: normalizedTarget,
        amount,
        senderLevel,
        targetLevel,
        todayKey,
        nowMs,
      });
      const { feePct, fee, receivedAmount, pairCount24h } = policy;

      if (
        targetProfile.moneyBalance + receivedAmount > MAX_SAFE_MONEY_BIGINT ||
        targetProfile.totalMoneyEarned + receivedAmount > MAX_SAFE_MONEY_BIGINT
      ) {
        throw new InvalidAmountError("Dompet penerima sudah mencapai batas maksimal.");
      }

      const nextSenderState = {
        ...senderState,
        dailyTransferOut: policy.nextTransferOut,
      };
      const nextTargetState = {
        ...targetState,
        dailyTransferIn: policy.nextTransferIn,
      };

      const totalAvailable = senderProfile.bankBalance + senderProfile.moneyBalance;
      if (totalAvailable < amount) {
        throw new InsufficientMoneyError(
          `Saldo Bank + Dompet tidak cukup! Butuh ${formatRupiah(amount)}, total saldomu ${formatRupiah(totalAvailable)} (Bank: ${formatRupiah(senderProfile.bankBalance)} | Dompet: ${formatRupiah(senderProfile.moneyBalance)}).`,
        );
      }

      const bankPaid = minBigInt(senderProfile.bankBalance, amount);
      const walletPaid = amount - bankPaid;

      const debitResult = await tx.groupMemberProfile.updateMany({
        where: {
          id: senderProfile.id,
          ...(bankPaid > 0n ? { bankBalance: { gte: bankPaid } } : {}),
          ...(walletPaid > 0n ? { moneyBalance: { gte: walletPaid } } : {}),
        },
        data: {
          ...(bankPaid > 0n ? { bankBalance: { decrement: bankPaid } } : {}),
          ...(walletPaid > 0n ? { moneyBalance: { decrement: walletPaid } } : {}),
          rpgState: serializeRpgState(nextSenderState),
        },
      });

      if (debitResult.count === 0) {
        throw new InsufficientMoneyError(
          `Saldo Bank + Dompet tidak cukup! Total saldomu: ${formatRupiah(totalAvailable)}.`,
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
          rpgState: serializeRpgState(nextTargetState),
        },
      });

      const bankSent = minBigInt(bankPaid, receivedAmount);
      const bankFee = bankPaid - bankSent;
      const walletSent = receivedAmount - bankSent;
      const walletFee = fee - bankFee;
      const feeNote = feePct > 5n ? `transfer_fee_progressive_${String(feePct)}pct` : "transfer_fee";

      if (bankSent > 0n) {
        await this.txRepo.create(
          {
            profileId: senderProfile.id,
            groupJid,
            userJid: normalizedSender,
            actorJid: normalizedSender,
            targetUserJid: normalizedTarget,
            asset: MemberTransactionAsset.BANK,
            type: MemberTransactionType.GIFT_SENT,
            amount: -bankSent,
            balanceBefore: senderProfile.bankBalance,
            balanceAfter: senderProfile.bankBalance - bankSent,
            correlationId,
            note: "transfer_sent_bank",
          },
          tx,
        );
      }

      if (walletSent > 0n) {
        await this.txRepo.create(
          {
            profileId: senderProfile.id,
            groupJid,
            userJid: normalizedSender,
            actorJid: normalizedSender,
            targetUserJid: normalizedTarget,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.GIFT_SENT,
            amount: -walletSent,
            balanceBefore: senderProfile.moneyBalance,
            balanceAfter: senderProfile.moneyBalance - walletSent,
            correlationId,
            note: "transfer_sent_wallet",
          },
          tx,
        );
      }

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
        if (bankFee > 0n) {
          await this.txRepo.create(
            {
              profileId: senderProfile.id,
              groupJid,
              userJid: normalizedSender,
              asset: MemberTransactionAsset.BANK,
              type: MemberTransactionType.TAX_DEBIT,
              amount: -bankFee,
              balanceBefore: senderProfile.bankBalance - bankSent,
              balanceAfter: updatedSender.bankBalance,
              correlationId,
              note: `${feeNote}_bank`,
            },
            tx,
          );
        }
        if (walletFee > 0n) {
          await this.txRepo.create(
            {
              profileId: senderProfile.id,
              groupJid,
              userJid: normalizedSender,
              asset: MemberTransactionAsset.MONEY,
              type: MemberTransactionType.TAX_DEBIT,
              amount: -walletFee,
              balanceBefore: senderProfile.moneyBalance - walletSent,
              balanceAfter: updatedSender.moneyBalance,
              correlationId,
              note: feeNote,
            },
            tx,
          );
        }
      }

      const settledTarget = await applyIncomePolicyInTx({
        tx,
        profile: updatedTarget,
        grossIncome: receivedAmount,
        correlationId,
        txRepo: this.txRepo,
        now,
        debtAlreadySettled: true,
        pendingTaxAlreadySettled: true,
      });

      return {
        amount,
        receivedAmount,
        tax: fee,
        feePct,
        pairCount24h,
        bankPaid,
        walletPaid,
        senderMoneyBalance: updatedSender.moneyBalance,
        senderBankBalance: updatedSender.bankBalance,
        targetMoneyBalance: settledTarget.moneyBalance,
      };
    });
  }
}
