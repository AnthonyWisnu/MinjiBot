import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { InsufficientMoneyError, InvalidAmountError } from "../../../types/memberEconomy";
import { formatRupiah, MAX_SAFE_MONEY_BIGINT } from "../../../utils/currency";
import { assertPlayerFree } from "../../rpg/economy/playerStatus.guard";
import { parseRpgState } from "../../rpg/rpgState";
import { generateCorrelationId, MAX_SAFE_ECONOMY_INT } from "../memberEconomy.service";
import { EXCHANGE_MONEY_PER_POINT } from "./wallet.constants";
import type { MoneyToPointsResult } from "./wallet.types";
import { MoneyTransfer } from "./moneyTransfer";

export abstract class PointsExchange extends MoneyTransfer {
  async exchangeMoneyToPoints(
    groupJid: string,
    userJid: string,
    pointsAmount: number,
  ): Promise<MoneyToPointsResult> {
    this.assertPositiveSafePoints(pointsAmount);

    const moneyCost = BigInt(pointsAmount) * EXCHANGE_MONEY_PER_POINT;
    if (moneyCost <= 0n || moneyCost > MAX_SAFE_MONEY_BIGINT) {
      throw new InvalidAmountError("Jumlah poin yang ingin ditukar terlalu besar.");
    }

    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      assertPlayerFree(parseRpgState(profile.rpgState), Date.now(), "menukar uang ke poin");

      if (profile.pointsBalance + pointsAmount > MAX_SAFE_ECONOMY_INT) {
        throw new InvalidAmountError("Saldo poin sudah mencapai batas maksimal.");
      }

      const updateResult = await tx.groupMemberProfile.updateMany({
        where: {
          id: profile.id,
          moneyBalance: { gte: moneyCost },
        },
        data: {
          moneyBalance: { decrement: moneyCost },
          pointsBalance: { increment: pointsAmount },
          totalPointsEarned: { increment: pointsAmount },
        },
      });

      if (updateResult.count === 0) {
        throw new InsufficientMoneyError(
          `Uang di dompet tidak cukup. Dibutuhkan ${formatRupiah(moneyCost)} untuk ${pointsAmount.toLocaleString("id-ID")} poin (kurs ${formatRupiah(EXCHANGE_MONEY_PER_POINT)}/poin).`,
        );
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
          type: MemberTransactionType.EXCHANGE_DEBIT,
          amount: -moneyCost,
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
          asset: MemberTransactionAsset.POINT,
          type: MemberTransactionType.EXCHANGE_CREDIT,
          amount: pointsAmount,
          balanceBefore: profile.pointsBalance,
          balanceAfter: updated.pointsBalance,
          correlationId,
        },
        tx,
      );

      return {
        pointsGained: pointsAmount,
        moneySpent: moneyCost,
        moneyBalance: updated.moneyBalance,
        pointsBalance: updated.pointsBalance,
      };
    });
  }

  protected assertPositiveSafeBigInt(amount: bigint): void {
    if (amount <= 0n || amount > MAX_SAFE_MONEY_BIGINT) {
      throw new InvalidAmountError("Nominal harus bilangan bulat positif yang valid.");
    }
  }

  private assertPositiveSafePoints(amount: number): void {
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > MAX_SAFE_ECONOMY_INT) {
      throw new InvalidAmountError(
        `Jumlah poin harus bilangan bulat positif (maksimal ${MAX_SAFE_ECONOMY_INT.toLocaleString("id-ID")}).`,
      );
    }
  }
}
