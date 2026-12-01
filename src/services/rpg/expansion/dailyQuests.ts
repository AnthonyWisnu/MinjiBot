import { applyIncomePolicyInTx } from "../economy/incomePolicy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { capXpBoost } from "../../member/economy/xpBoost.policy";
import { clampMoneyCredit } from "../../../utils/currency";
import { toWibDateKey } from "../../../utils/wibDate";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { ACHIEVEMENT_SPECS, DAILY_QUEST_SPECS } from "../rpgExpansionCatalog";
import {
  parseRpgState,
  serializeRpgState,
  withAchievementsAdded,
  withDailyQuestClaimed,
} from "../rpgState";
import type {
  DailyQuestItemStatus,
  DailyQuestOverview,
  ClaimDailyQuestsResult,
  AchievementsOverview,
} from "./expansion.types";
import { evaluateDailyQuestCompletion, evaluateQualifiedAchievements } from "./progressionRules";
import { ExpansionContext } from "./expansionContext";

export abstract class DailyQuests extends ExpansionContext {
  async getDailyQuests(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<DailyQuestOverview> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);
    const todayKey = toWibDateKey(now);
    const claimedSet = new Set(
      state.dailyQuest.dateKey === todayKey ? state.dailyQuest.claimedIds : [],
    );
    const completion = evaluateDailyQuestCompletion(profile, state, todayKey);

    const items: DailyQuestItemStatus[] = DAILY_QUEST_SPECS.map((spec) => ({
      spec,
      completed: completion[spec.id],
      claimed: claimedSet.has(spec.id),
    }));
    const claimableCount = items.filter((item) => item.completed && !item.claimed).length;

    return { dateKey: todayKey, items, claimableCount };
  }

  async claimDailyQuests(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<ClaimDailyQuestsResult> {
    const todayKey = toWibDateKey(now);
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const claimedSet = new Set(
        state.dailyQuest.dateKey === todayKey ? state.dailyQuest.claimedIds : [],
      );
      const completion = evaluateDailyQuestCompletion(profile, state, todayKey);

      const claimable = DAILY_QUEST_SPECS.filter(
        (spec) => completion[spec.id] && !claimedSet.has(spec.id),
      );
      if (claimable.length === 0) {
        const allAlreadyClaimed = DAILY_QUEST_SPECS.every((spec) => claimedSet.has(spec.id));
        if (allAlreadyClaimed) {
          throw new AppUserError(
            "Semua misi harian hari ini sudah kamu klaim! Misi akan direset pukul 00:00 WIB.",
          );
        }
        throw new AppUserError(
          "Belum ada misi selesai yang siap diklaim. Cek progresmu di .misi terlebih dahulu.",
        );
      }

      const rawMoney = claimable.reduce((acc, q) => acc + q.rewardMoney, 0n);
      const moneyCredit = clampMoneyCredit(profile.moneyBalance, rawMoney);
      const totalLimit = claimable.reduce((acc, q) => acc + q.rewardLimit, 0);
      const baseXp = claimable.reduce((acc, q) => acc + q.rewardXp, 0);
      const totalXp = capXpBoost(baseXp, applyGroupXpEvent(
        groupJid,
        baseXp,
        now.getTime(),
      ), state.legacyStars);
      const nextState = withDailyQuestClaimed(
        state,
        todayKey,
        claimable.map((q) => q.id),
      );

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          moneyBalance: { increment: moneyCredit },
          totalMoneyEarned: { increment: moneyCredit },
          limitBalance: { increment: totalLimit },
          totalLimitsEarned: { increment: totalLimit },
          experience: { increment: totalXp },
          rpgState: serializeRpgState(nextState),
        },
      });

      if (moneyCredit > 0n) {
        await this.txRepo.create(
          {
            profileId: profile.id,
            groupJid,
            userJid,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.DAILY_REWARD,
            amount: moneyCredit,
            balanceBefore: profile.moneyBalance,
            balanceAfter: updated.moneyBalance,
            correlationId,
            note: `daily_quest:${todayKey}:${claimable.map((q) => q.id).join(",")}`,
          },
          tx,
        );
      }

      if (totalLimit > 0) {
        await this.txRepo.create(
          {
            profileId: profile.id,
            groupJid,
            userJid,
            asset: MemberTransactionAsset.LIMIT,
            type: MemberTransactionType.DAILY_REWARD,
            amount: totalLimit,
            balanceBefore: profile.limitBalance,
            balanceAfter: updated.limitBalance,
            correlationId,
            note: `daily_quest_limit:${todayKey}`,
          },
          tx,
        );
      }

      if (totalXp > 0) {
        await this.txRepo.create(
          {
            profileId: profile.id,
            groupJid,
            userJid,
            asset: MemberTransactionAsset.EXPERIENCE,
            type: MemberTransactionType.DAILY_REWARD,
            amount: totalXp,
            balanceBefore: profile.experience,
            balanceAfter: updated.experience,
            correlationId,
            note: `daily_quest_xp:${todayKey}`,
          },
          tx,
        );
      }

      const settledProfile = await applyIncomePolicyInTx({
        tx,
        profile: updated,
        grossIncome: moneyCredit,
        correlationId,
        txRepo: this.txRepo,
        now: now,
      });
      return {
        dateKey: todayKey,
        claimedQuests: claimable,
        totalMoney: moneyCredit,
        totalLimit,
        totalXp,
        currentMoney: settledProfile.moneyBalance,
        currentLimit: updated.limitBalance,
      };
    });
  }

  async getAchievements(groupJid: string, userJid: string): Promise<AchievementsOverview> {
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const existing = new Set(state.achievements);
      const qualified = evaluateQualifiedAchievements(profile, state);

      const newlyUnlocked = ACHIEVEMENT_SPECS.filter(
        (spec) => qualified.has(spec.id) && !existing.has(spec.id),
      );

      let bonusMoney = 0n;
      let bonusLimit = 0;
      let bonusXp = 0;

      if (newlyUnlocked.length > 0) {
        const rawMoney = newlyUnlocked.reduce((acc, a) => acc + a.rewardMoney, 0n);
        bonusMoney = clampMoneyCredit(profile.moneyBalance, rawMoney);
        bonusLimit = newlyUnlocked.reduce((acc, a) => acc + a.rewardLimit, 0);
        const baseXp = newlyUnlocked.reduce((acc, a) => acc + a.rewardXp, 0);
        bonusXp = capXpBoost(baseXp, applyGroupXpEvent(
          groupJid,
          baseXp,
        ), state.legacyStars);

        const nextState = withAchievementsAdded(
          state,
          newlyUnlocked.map((a) => a.id),
        );

        const updated = await tx.groupMemberProfile.update({
          where: { id: profile.id },
          data: {
            moneyBalance: { increment: bonusMoney },
            totalMoneyEarned: { increment: bonusMoney },
            limitBalance: { increment: bonusLimit },
            totalLimitsEarned: { increment: bonusLimit },
            experience: { increment: bonusXp },
            rpgState: serializeRpgState(nextState),
          },
        });

        if (bonusMoney > 0n) {
          await this.txRepo.create(
            {
              profileId: profile.id,
              groupJid,
              userJid,
              asset: MemberTransactionAsset.MONEY,
              type: MemberTransactionType.RPG_EARN,
              amount: bonusMoney,
              balanceBefore: profile.moneyBalance,
              balanceAfter: updated.moneyBalance,
              correlationId,
              note: `achievement:${newlyUnlocked.map((a) => a.id).join(",")}`,
            },
            tx,
          );
        }

        if (bonusLimit > 0) {
          await this.txRepo.create(
            {
              profileId: profile.id,
              groupJid,
              userJid,
              asset: MemberTransactionAsset.LIMIT,
              type: MemberTransactionType.DAILY_REWARD,
              amount: bonusLimit,
              balanceBefore: profile.limitBalance,
              balanceAfter: updated.limitBalance,
              correlationId,
              note: `achievement_limit:${newlyUnlocked.map((a) => a.id).join(",")}`,
            },
            tx,
          );
        }

        if (bonusXp > 0) {
          await this.txRepo.create(
            {
              profileId: profile.id,
              groupJid,
              userJid,
              asset: MemberTransactionAsset.EXPERIENCE,
              type: MemberTransactionType.DAILY_REWARD,
              amount: bonusXp,
              balanceBefore: profile.experience,
              balanceAfter: updated.experience,
              correlationId,
              note: `achievement_xp:${newlyUnlocked.map((a) => a.id).join(",")}`,
            },
            tx,
          );
        }

        await applyIncomePolicyInTx({
          tx,
          profile: updated,
          grossIncome: bonusMoney,
          correlationId,
          txRepo: this.txRepo,
          now: new Date(),
        });
        for (const a of newlyUnlocked) {
          existing.add(a.id);
        }
      }

      const unlocked = ACHIEVEMENT_SPECS.filter((spec) => existing.has(spec.id));
      const locked = ACHIEVEMENT_SPECS.filter((spec) => !existing.has(spec.id));

      return {
        unlocked,
        newlyUnlocked,
        locked,
        bonusMoney,
        bonusLimit,
        bonusXp,
      };
    });
  }
}
