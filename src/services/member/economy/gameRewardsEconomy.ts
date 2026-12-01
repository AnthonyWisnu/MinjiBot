import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { DuplicateOperationError } from "../../../types/memberEconomy";
import { clampMoneyCredit } from "../../../utils/currency";
import { capFragmentedGameReward, reserveDailyGameReward } from "../../game/rewards/dailyGameRewards";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { lockMemberProfilesInTx } from "../../rpg/economy/concurrencyLock.helper";
import { applyIncomePolicyInTx } from "../../rpg/economy/incomePolicy.service";
import { getLegacyStarXpBonusPercent, parseRpgState, serializeRpgState } from "../../rpg/rpgState";
import { resolveRank } from "../rank.service";
import { MAX_SAFE_ECONOMY_INT } from "./economyRules";
import { OrphanedReservations } from "./orphanedReservations";

export interface GameWinInput {
  groupJid: string;
  userJid: string;
  points: number;
  xp: number;
  money: bigint;
  idempotencyKey: string;
  correlationId: string;
  note: string;
  now?: Date;
  quotaRoundId?: string;
  recordResult?: boolean;
}

export interface GameWinSettlement {
  points: number;
  xp: number;
  money: bigint;
  levelMultiplier: number;
  capped: boolean;
  reason?: "ok" | "cooldown" | "daily_cap";
  remainingCooldownMs?: number;
}

export abstract class GameRewardsEconomy extends OrphanedReservations {
  async awardGameWinBundle(input: GameWinInput): Promise<GameWinSettlement> {
    if (await this.txRepo.findByIdempotencyKey(input.idempotencyKey)) throw new DuplicateOperationError();
    const now = input.now ?? new Date();
    const result = await this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, input.groupJid, input.userJid);
      const profile = await this.profileRepo.findOrCreate(input.groupJid, input.userJid, tx);
      if (await this.txRepo.findByIdempotencyKey(input.idempotencyKey, tx)) throw new DuplicateOperationError();
      const state = parseRpgState(profile.rpgState);
      const reservation = reserveDailyGameReward(state.dailyGameRewards, now, input.quotaRoundId);
      const fragment = capFragmentedGameReward(reservation.next, input.quotaRoundId, input.points, input.xp, input.money);
      const points = reservation.allowed ? Math.min(fragment.points, Math.max(0, MAX_SAFE_ECONOMY_INT - profile.pointsBalance)) : 0;
      const boostedXp = Math.round(fragment.xp * (1 + getLegacyStarXpBonusPercent(state) / 100));
      const xp = Math.min(Math.max(0, MAX_SAFE_ECONOMY_INT - profile.experience), reservation.allowed
        ? Math.min(fragment.xp * 2, applyGroupXpEvent(input.groupJid, boostedXp, now.getTime())) : reservation.consolationXp);
      const money = reservation.allowed ? clampMoneyCredit(profile.moneyBalance, fragment.money) : 0n;
      const nextState = { ...state, dailyGameRewards: reservation.allowed ? fragment.next : reservation.next };
      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          pointsBalance: { increment: points }, totalPointsEarned: { increment: points },
          experience: { increment: xp }, moneyBalance: { increment: money },
          totalMoneyEarned: { increment: money },
          ...(input.recordResult === false
            ? {}
            : {
                totalGamesPlayed: { increment: 1 },
                ...(reservation.allowed ? { totalGamesWon: { increment: 1 } } : {}),
              }),
          rpgState: serializeRpgState(nextState),
        },
      });
      const base = {
        profileId: profile.id, groupJid: input.groupJid, userJid: input.userJid,
        type: MemberTransactionType.GAME_REWARD, correlationId: input.correlationId,
      };
      await this.txRepo.create({
        ...base, asset: MemberTransactionAsset.POINT, amount: points,
        balanceBefore: profile.pointsBalance, balanceAfter: updated.pointsBalance,
        idempotencyKey: input.idempotencyKey, note: input.note,
      }, tx);
      if (xp > 0) await this.txRepo.create({
        ...base, asset: MemberTransactionAsset.EXPERIENCE, amount: xp,
        balanceBefore: profile.experience, balanceAfter: updated.experience,
      }, tx);
      if (money > 0n) await this.txRepo.create({
        ...base, asset: MemberTransactionAsset.MONEY, amount: money,
        balanceBefore: profile.moneyBalance, balanceAfter: updated.moneyBalance,
      }, tx);
      if (money > 0n) await applyIncomePolicyInTx({
        tx, profile: updated, grossIncome: money, correlationId: input.correlationId,
        txRepo: this.txRepo, now,
      });
      return {
        points,
        xp,
        money,
        capped: !reservation.allowed,
        reason: reservation.reason,
        remainingCooldownMs: reservation.remainingCooldownMs,
        oldXp: profile.experience,
        newXp: updated.experience,
      };
    });
    const oldRank = resolveRank(result.oldXp);
    const newRank = resolveRank(result.newXp);
    if (oldRank !== newRank) void this.levelUpNotifier.notifyLevelUp({
      groupJid: input.groupJid, userJid: input.userJid, oldRank, newRank, newXp: result.newXp,
    });
    return {
      points: result.points,
      xp: result.xp,
      money: result.money,
      capped: result.capped,
      reason: result.reason,
      remainingCooldownMs: result.remainingCooldownMs,
      levelMultiplier: 1,
    };
  }
}
