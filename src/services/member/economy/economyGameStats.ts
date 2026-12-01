import { MemberTransactionAsset, MemberTransactionType, type GroupMemberProfile } from "@prisma/client";
import { DuplicateOperationError, type RecordGameResultInput } from "../../../types/memberEconomy";
import { MoneyCredit } from "./moneyCredit";

export abstract class EconomyGameStats extends MoneyCredit {
  async recordGameResult(input: RecordGameResultInput): Promise<GroupMemberProfile> {
    if (input.idempotencyKey) {
      const existing = await this.txRepo.findByIdempotencyKey(input.idempotencyKey);
      if (existing) {
        throw new DuplicateOperationError();
      }
    }

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(input.groupJid, input.userJid, tx);

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          totalGamesPlayed: { increment: 1 },
          ...(input.won ? { totalGamesWon: { increment: 1 } } : {}),
        },
      });

      if (input.idempotencyKey) {
        await this.txRepo.create(
          {
            profileId: profile.id,
            groupJid: input.groupJid,
            userJid: input.userJid,
            asset: MemberTransactionAsset.POINT,
            type: MemberTransactionType.GAME_REWARD,
            amount: 0,
            correlationId: input.correlationId,
            idempotencyKey: input.idempotencyKey,
            note: input.won ? "game-win-stat" : "game-played-stat",
          },
          tx,
        );
      }

      return updated;
    });
  }
}
