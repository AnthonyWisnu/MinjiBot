import { applyIncomePolicyInTx } from "../../rpg/economy/incomePolicy.service";
import { lockMemberProfilesInTx } from "../../rpg/economy/concurrencyLock.helper";
import { MemberTransactionAsset, MemberTransactionType, type GroupMemberProfile } from "@prisma/client";
import {
  clampMoneyCredit,
  computeLevelMoneyMultiplier,
  MAX_SAFE_MONEY_BIGINT,
  scaleMoneyByLevel,
} from "../../../utils/currency";
import { DuplicateOperationError, InvalidAmountError, type CreditMoneyInput } from "../../../types/memberEconomy";
import { resolveEffectiveLevel } from "../level.service";
import { EconomySetters } from "./economySetters";
import { generateCorrelationId } from "./economyRules";

export abstract class MoneyCredit extends EconomySetters {
  async creditMoney(input: CreditMoneyInput): Promise<{
    profile: GroupMemberProfile;
    amountCredited: bigint;
    levelMultiplier: number;
  }> {
    if (input.amount <= 0n || input.amount > MAX_SAFE_MONEY_BIGINT) {
      throw new InvalidAmountError("Nominal uang harus lebih dari 0.");
    }

    if (input.idempotencyKey) {
      const existing = await this.txRepo.findByIdempotencyKey(input.idempotencyKey);
      if (existing) {
        throw new DuplicateOperationError();
      }
    }

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, input.groupJid, input.userJid);
      const profile = await this.profileRepo.findOrCreate(input.groupJid, input.userJid, tx);
      const level = resolveEffectiveLevel(profile);
      const scaleReward = input.scaleByLevel && input.type !== "GAME_REWARD";
      const levelMultiplier = scaleReward ? computeLevelMoneyMultiplier(level) : 1;
      const rawScaled = scaleReward ? scaleMoneyByLevel(input.amount, level) : input.amount;
      const amountCredited = clampMoneyCredit(profile.moneyBalance, rawScaled);

      if (amountCredited <= 0n) {
        return { profile, amountCredited: 0n, levelMultiplier };
      }

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          moneyBalance: { increment: amountCredited },
          totalMoneyEarned: { increment: amountCredited },
        },
      });

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid: input.groupJid,
          userJid: input.userJid,
          actorJid: input.actorJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType[input.type],
          amount: amountCredited,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId: input.correlationId,
          idempotencyKey: input.idempotencyKey,
          note: input.note,
        },
        tx,
      );

      const settledProfile = input.type === "GAME_REWARD" || input.type === "RPG_EARN"
        ? await applyIncomePolicyInTx({
          tx, profile: updated, grossIncome: amountCredited, txRepo: this.txRepo,
          correlationId: input.correlationId ?? generateCorrelationId(), now: new Date(),
        }) : updated;
      return { profile: settledProfile, amountCredited, levelMultiplier };
    });
  }
}
