import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { InsufficientMoneyError, InvalidAmountError } from "../../../types/memberEconomy";
import { formatRupiah, MAX_SAFE_MONEY_BIGINT } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { toWibDateKey } from "../../../utils/wibDate";
import { creditTreasuryInTx } from "../../rpg/autoWealthTax";
import { lockMemberProfilesInTx } from "../../rpg/economy/concurrencyLock.helper";
import { applyIncomePolicyInTx } from "../../rpg/economy/incomePolicy.service";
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
          rpgState: serializeRpgState(nextTargetState),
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
            note: feePct > 5n ? `transfer_fee_progressive_${String(feePct)}pct` : "transfer_fee",
          },
          tx,
        );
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
        senderMoneyBalance: updatedSender.moneyBalance,
        targetMoneyBalance: settledTarget.moneyBalance,
      };
    });
  }
}
