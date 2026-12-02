import { MemberTransactionAsset, MemberTransactionType, type GroupMemberProfile } from "@prisma/client";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { resolveRank } from "../rank.service";
import {
  DuplicateOperationError,
  InvalidAmountError,
  type CreditXpInput,
  type SetLimitInput,
  type SetXpInput,
} from "../../../types/memberEconomy";
import { MAX_SAFE_ECONOMY_INT, validatePositiveAmount, validateNonNegativeAmount } from "./economyRules";
import { LimitReservation } from "./limitReservation";
import { parseRpgState, serializeRpgState } from "../../rpg/rpgState";
import { reserveConsolationXp } from "../../game/rewards/dailyGameRewards";
import { capXpBoost } from "./xpBoost.policy";
import { lockMemberProfilesInTx } from "../../rpg/economy/concurrencyLock.helper";

function isConsolationGameNote(note?: string): boolean {
  if (!note) return false;
  return note === "werewolf_lose_xp"
    || note.endsWith("-wrong-xp")
    || note.endsWith("-surrender-xp")
    || note.endsWith("-fail-xp")
    || note.endsWith("-consolation-xp")
    || note.endsWith("-participation-xp");
}

export abstract class EconomySetters extends LimitReservation {
  async setLimit(input: SetLimitInput): Promise<GroupMemberProfile> {
    validateNonNegativeAmount(input.amount);

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, input.groupJid, input.userJid);
      const profile = await this.profileRepo.findOrCreate(input.groupJid, input.userJid, tx);

      if (input.amount > MAX_SAFE_ECONOMY_INT) {
        throw new InvalidAmountError(
          `Saldo limit melebihi batas maksimum (${MAX_SAFE_ECONOMY_INT.toLocaleString("id-ID")})`,
        );
      }

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: { limitBalance: input.amount },
      });

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid: input.groupJid,
          userJid: input.userJid,
          actorJid: input.actorJid,
          asset: MemberTransactionAsset.LIMIT,
          type: MemberTransactionType.SUPER_OWNER_SET,
          amount: input.amount - profile.limitBalance,
          balanceBefore: profile.limitBalance,
          balanceAfter: updated.limitBalance,
          note: input.note,
        },
        tx,
      );

      return updated;
    });
  }

  async creditXp(input: CreditXpInput): Promise<GroupMemberProfile> {
    validatePositiveAmount(input.amount);

    if (input.idempotencyKey) {
      const existing = await this.txRepo.findByIdempotencyKey(input.idempotencyKey);
      if (existing) {
        throw new DuplicateOperationError();
      }
    }

    let oldExperience = 0;

    const updated = await this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, input.groupJid, input.userJid);
      const profile = await this.profileRepo.findOrCreate(input.groupJid, input.userJid, tx);
      oldExperience = profile.experience;
      const state = parseRpgState(profile.rpgState);
      const rawAmount = Math.min(MAX_SAFE_ECONOMY_INT, capXpBoost(
        input.amount, applyGroupXpEvent(input.groupJid, input.amount), state.legacyStars,
      ));
      const isConsolation = input.type === "GAME_REWARD" && isConsolationGameNote(input.note);
      const consolationRes = isConsolation
        ? reserveConsolationXp(state.dailyGameRewards, rawAmount, new Date())
        : null;
      const effectiveAmount = consolationRes ? consolationRes.xp : rawAmount;
      if (effectiveAmount <= 0) {
        return profile;
      }

      if (profile.experience + effectiveAmount > MAX_SAFE_ECONOMY_INT) {
        throw new InvalidAmountError(
          `Saldo XP melebihi batas maksimum (${MAX_SAFE_ECONOMY_INT.toLocaleString("id-ID")})`,
        );
      }

      const updatedProfile = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          experience: { increment: effectiveAmount },
          ...(consolationRes
            ? { rpgState: serializeRpgState({ ...state, dailyGameRewards: consolationRes.next }) }
            : {}),
        },
      });

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid: input.groupJid,
          userJid: input.userJid,
          actorJid: input.actorJid,
          asset: MemberTransactionAsset.EXPERIENCE,
          type: MemberTransactionType[input.type],
          amount: effectiveAmount,
          balanceBefore: profile.experience,
          balanceAfter: updatedProfile.experience,
          correlationId: input.correlationId,
          idempotencyKey: input.idempotencyKey,
          note: input.note,
        },
        tx,
      );

      return updatedProfile;
    });

    const oldRank = resolveRank(oldExperience);
    const newRank = resolveRank(updated.experience);

    if (newRank !== oldRank && updated.experience > oldExperience) {
      void this.levelUpNotifier.notifyLevelUp({
        groupJid: input.groupJid,
        userJid: input.userJid,
        oldRank,
        newRank,
        newXp: updated.experience,
      });
    }

    return updated;
  }

  async setXp(input: SetXpInput): Promise<GroupMemberProfile> {
    validateNonNegativeAmount(input.amount);

    let oldExperience = 0;

    const updated = await this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, input.groupJid, input.userJid);
      const profile = await this.profileRepo.findOrCreate(input.groupJid, input.userJid, tx);
      oldExperience = profile.experience;

      const updatedProfile = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: { experience: input.amount },
      });

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid: input.groupJid,
          userJid: input.userJid,
          actorJid: input.actorJid,
          asset: MemberTransactionAsset.EXPERIENCE,
          type: MemberTransactionType.SUPER_OWNER_SET,
          amount: input.amount,
          balanceBefore: profile.experience,
          balanceAfter: updatedProfile.experience,
          note: input.note,
        },
        tx,
      );

      return updatedProfile;
    });

    const oldRank = resolveRank(oldExperience);
    const newRank = resolveRank(updated.experience);

    if (newRank !== oldRank && updated.experience > oldExperience) {
      void this.levelUpNotifier.notifyLevelUp({
        groupJid: input.groupJid,
        userJid: input.userJid,
        oldRank,
        newRank,
        newXp: updated.experience,
      });
    }

    return updated;
  }
}
