import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { InsufficientBankError, InsufficientMoneyError, InvalidAmountError } from "../../../types/memberEconomy";
import { formatRupiah, MAX_SAFE_MONEY_BIGINT } from "../../../utils/currency";
import { assertPlayerFree } from "../../rpg/economy/playerStatus.guard";
import { parseRpgState } from "../../rpg/rpgState";
import { generateCorrelationId } from "../memberEconomy.service";
import type { BankTransferResult } from "./wallet.constants";
import { WalletContext } from "./walletContext";

export abstract class BankOperations extends WalletContext {
  async depositToBank(
    groupJid: string,
    userJid: string,
    amountOrAll: bigint | "all",
  ): Promise<BankTransferResult> {
    if (amountOrAll !== "all") {
      this.assertPositiveSafeBigInt(amountOrAll);
    }

    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      assertPlayerFree(parseRpgState(profile.rpgState), Date.now(), "menyetor uang ke Bank");
      const amount = amountOrAll === "all" ? profile.moneyBalance : amountOrAll;

      if (amount <= 0n || profile.moneyBalance < amount) {
        throw new InsufficientMoneyError(
          `Uang di dompet tidak cukup. Saldo dompet saat ini: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      if (profile.bankBalance + amount > MAX_SAFE_MONEY_BIGINT) {
        throw new InvalidAmountError("Saldo Bank/ATM telah mencapai batas maksimal.");
      }

      const updateResult = await tx.groupMemberProfile.updateMany({
        where: {
          id: profile.id,
          moneyBalance: { gte: amount },
        },
        data: {
          moneyBalance: { decrement: amount },
          bankBalance: { increment: amount },
        },
      });

      if (updateResult.count === 0) {
        throw new InsufficientMoneyError("Uang di dompet tidak cukup untuk disetor ke Bank.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({
        where: { id: profile.id },
      });

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.BANK_DEPOSIT,
          amount: -amount,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
        },
        tx,
      );

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.BANK,
          type: MemberTransactionType.BANK_DEPOSIT,
          amount,
          balanceBefore: profile.bankBalance,
          balanceAfter: updated.bankBalance,
          correlationId,
        },
        tx,
      );

      return {
        amount,
        moneyBalance: updated.moneyBalance,
        bankBalance: updated.bankBalance,
      };
    });
  }

  async withdrawFromBank(
    groupJid: string,
    userJid: string,
    amountOrAll: bigint | "all",
  ): Promise<BankTransferResult> {
    if (amountOrAll !== "all") {
      this.assertPositiveSafeBigInt(amountOrAll);
    }

    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      assertPlayerFree(parseRpgState(profile.rpgState), Date.now(), "menarik uang dari Bank");
      const amount = amountOrAll === "all" ? profile.bankBalance : amountOrAll;

      if (amount <= 0n || profile.bankBalance < amount) {
        throw new InsufficientBankError(
          `Saldo di Bank/ATM tidak cukup. Saldo Bank saat ini: ${formatRupiah(profile.bankBalance)}.`,
        );
      }

      if (profile.moneyBalance + amount > MAX_SAFE_MONEY_BIGINT) {
        throw new InvalidAmountError("Saldo dompet telah mencapai batas maksimal.");
      }

      const updateResult = await tx.groupMemberProfile.updateMany({
        where: {
          id: profile.id,
          bankBalance: { gte: amount },
        },
        data: {
          bankBalance: { decrement: amount },
          moneyBalance: { increment: amount },
        },
      });

      if (updateResult.count === 0) {
        throw new InsufficientBankError("Saldo di Bank/ATM tidak cukup untuk ditarik.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({
        where: { id: profile.id },
      });

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.BANK,
          type: MemberTransactionType.BANK_WITHDRAW,
          amount: -amount,
          balanceBefore: profile.bankBalance,
          balanceAfter: updated.bankBalance,
          correlationId,
        },
        tx,
      );

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.BANK_WITHDRAW,
          amount,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
        },
        tx,
      );

      return {
        amount,
        moneyBalance: updated.moneyBalance,
        bankBalance: updated.bankBalance,
      };
    });
  }
}
