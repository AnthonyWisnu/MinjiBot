import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { logger } from "../../../config/logger";
import { AppUserError } from "../../../errors/appUserError";
import { clampMoneyCredit, formatRemainingDuration, formatRupiah, minBigInt } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { resolveEffectiveLevel } from "../../member/level.service";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { creditTreasuryInTx } from "../../rpg/autoWealthTax";
import { lockMemberProfilesInTx } from "../../rpg/economy/concurrencyLock.helper";
import { applyIncomePolicyInTx } from "../../rpg/economy/incomePolicy.service";
import { assertPlayerFree } from "../../rpg/economy/playerStatus.guard";
import { getRemainingCooldownMs, parseRpgState, serializeRpgState, withUpdatedCooldown } from "../../rpg/rpgState";
import { applyEvenOddsTableFee, CASINO_TABLE_COOLDOWN_MS, getCasinoBetCap } from "./casinoBet.policy";
import { CasinoState } from "./casinoState";
import { reserveCasinoXp } from "./casinoXp.policy";

export abstract class CasinoSettlement extends CasinoState {
  protected async settleMoneyDelta(input: {
    groupJid: string;
    userJid: string;
    bet: bigint;
    netDelta: bigint; // positive = win net, negative = loss, 0 = draw
    xp: number;
    note: string;
  }): Promise<{ newBalance: bigint; deltaApplied: bigint; xpCredited: number; casinoXpUsed: number; casinoXpLimit: number }> {
    const normUser = normalizeUserJid(input.userJid);
    const nowMs = Date.now();
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, input.groupJid, normUser);
      const prof = await this.profileRepo.findOrCreate(input.groupJid, normUser, tx);
      const state = parseRpgState(prof.rpgState);
      assertPlayerFree(state, nowMs, "bermain kasino");
      const remaining = getRemainingCooldownMs(state, "casino_table", CASINO_TABLE_COOLDOWN_MS, nowMs);
      if (remaining > 0) throw new AppUserError(`Tunggu ${formatRemainingDuration(remaining)} sebelum bertaruh lagi.`);
      const betCap = getCasinoBetCap(resolveEffectiveLevel(prof));
      if (input.bet > betCap) throw new AppUserError(`Batas taruhan untuk levelmu adalah ${formatRupiah(betCap)}.`);
      const cooldownState = withUpdatedCooldown(state, "casino_table", nowMs);
      const casinoXp = reserveCasinoXp(cooldownState, applyGroupXpEvent(input.groupJid, input.xp, nowMs), nowMs);
      const xpCredited = casinoXp.xp;
      if (prof.moneyBalance < input.bet) {
        throw new AppUserError(
          `Uang dompetmu kurang untuk taruhan ${formatRupiah(input.bet)} (dompet: ${formatRupiah(prof.moneyBalance)}).`,
        );
      }

      const feeResult = input.note === "casino_coinflip" || input.note === "suit_vs_bot"
        ? applyEvenOddsTableFee(input.bet, input.netDelta) : { delta: input.netDelta, fee: 0n };
      let deltaApplied = feeResult.delta;
      if (deltaApplied > 0n) {
        deltaApplied = clampMoneyCredit(prof.moneyBalance, deltaApplied);
      } else if (deltaApplied < 0n) {
        const loss = minBigInt(prof.moneyBalance, -deltaApplied);
        deltaApplied = -loss;
      }

      const updated = await tx.groupMemberProfile.update({
        where: { id: prof.id },
        data: {
          ...(deltaApplied > 0n
            ? {
                moneyBalance: { increment: deltaApplied },
                totalMoneyEarned: { increment: deltaApplied },
              }
            : deltaApplied < 0n
              ? { moneyBalance: { decrement: -deltaApplied } }
              : {}),
          experience: { increment: xpCredited },
          rpgState: serializeRpgState(casinoXp.nextState),
        },
      });
      if (feeResult.fee > 0n) await creditTreasuryInTx(tx, input.groupJid, feeResult.fee);

      if (deltaApplied !== 0n) {
        await this.txRepo.create(
          {
            profileId: prof.id,
            groupJid: input.groupJid,
            userJid: normUser,
            asset: MemberTransactionAsset.MONEY,
            type: deltaApplied > 0n ? MemberTransactionType.GAME_REWARD : MemberTransactionType.RPG_LOSS,
            amount: deltaApplied,
            balanceBefore: prof.moneyBalance,
            balanceAfter: updated.moneyBalance,
            correlationId,
            note: input.note,
          },
          tx,
        );
      }

      const settledProfile = await applyIncomePolicyInTx({
        tx, profile: updated, grossIncome: deltaApplied, correlationId: correlationId,
        txRepo: this.txRepo, now: new Date(),
      });
      return {
        newBalance: settledProfile.moneyBalance,
        deltaApplied,
        xpCredited,
        casinoXpUsed: casinoXp.used,
        casinoXpLimit: casinoXp.limit,
      };
    });
  }

  protected async escrowBet(input: {
    groupJid: string;
    userJid: string;
    bet: bigint;
    totalBetCapCheck?: bigint;
    checkCooldown?: boolean;
    note: string;
    nowMs?: number;
  }): Promise<bigint> {
    const normUser = normalizeUserJid(input.userJid);
    const nowMs = input.nowMs ?? Date.now();
    const correlationId = generateCorrelationId();
    const checkCooldown = input.checkCooldown ?? true;
    const capCheckAmount = input.totalBetCapCheck ?? input.bet;

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, input.groupJid, normUser);
      const prof = await this.profileRepo.findOrCreate(input.groupJid, normUser, tx);
      const state = parseRpgState(prof.rpgState);
      assertPlayerFree(state, nowMs, "bermain kasino");
      if (checkCooldown) {
        const remaining = getRemainingCooldownMs(state, "casino_table", CASINO_TABLE_COOLDOWN_MS, nowMs);
        if (remaining > 0) throw new AppUserError(`Tunggu ${formatRemainingDuration(remaining)} sebelum bertaruh lagi.`);
      }
      const cap = getCasinoBetCap(resolveEffectiveLevel(prof));
      if (capCheckAmount > cap) {
        throw new AppUserError(`Batas taruhan untuk levelmu adalah ${formatRupiah(cap)}.`);
      }
      if (prof.moneyBalance < input.bet) {
        throw new AppUserError(
          `Dompetmu kurang untuk taruhan ${formatRupiah(input.bet)} (dompet: ${formatRupiah(prof.moneyBalance)}).`,
        );
      }

      const nextState = checkCooldown
        ? serializeRpgState(withUpdatedCooldown(state, "casino_table", nowMs))
        : prof.rpgState;
      if (tx.groupMemberProfile.updateMany) {
        const res = await tx.groupMemberProfile.updateMany({
          where: { id: prof.id, moneyBalance: { gte: input.bet } },
          data: {
            moneyBalance: { decrement: input.bet },
            ...(checkCooldown ? { rpgState: nextState } : {}),
          },
        });
        if (res.count === 0) {
          throw new AppUserError(`Dompetmu kurang untuk taruhan ${formatRupiah(input.bet)}.`);
        }
      } else {
        await tx.groupMemberProfile.update({
          where: { id: prof.id },
          data: {
            moneyBalance: { decrement: input.bet },
            ...(checkCooldown ? { rpgState: nextState } : {}),
          },
        });
      }

      const balanceAfter = prof.moneyBalance - input.bet;
      await this.txRepo.create(
        {
          profileId: prof.id,
          groupJid: input.groupJid,
          userJid: normUser,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -input.bet,
          balanceBefore: prof.moneyBalance,
          balanceAfter,
          correlationId,
          note: input.note,
        },
        tx,
      );
      return balanceAfter;
    });
  }

  protected async settleEscrowedBet(input: {
    groupJid: string;
    userJid: string;
    principal: bigint;
    netDelta: bigint;
    xp: number;
    note: string;
    nowMs?: number;
  }): Promise<{ newBalance: bigint; xpCredited: number }> {
    const normUser = normalizeUserJid(input.userJid);
    const nowMs = input.nowMs ?? Date.now();
    const correlationId = generateCorrelationId();
    const rawPayout = input.principal + input.netDelta;
    const payout = rawPayout > 0n ? rawPayout : 0n;
    const rawNetProfit = input.netDelta > 0n ? input.netDelta : 0n;

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, input.groupJid, normUser);
      const prof = await this.profileRepo.findOrCreate(input.groupJid, normUser, tx);
      const casinoXp = reserveCasinoXp(parseRpgState(prof.rpgState), applyGroupXpEvent(input.groupJid, input.xp, nowMs), nowMs);
      const xpCredited = casinoXp.xp;
      const credit = payout > 0n ? clampMoneyCredit(prof.moneyBalance, payout) : 0n;
      const earnedProfit = rawNetProfit > 0n ? minBigInt(rawNetProfit, credit) : 0n;

      const updated = await tx.groupMemberProfile.update({
        where: { id: prof.id },
        data: {
          ...(credit > 0n
            ? {
                moneyBalance: { increment: credit },
                ...(earnedProfit > 0n ? { totalMoneyEarned: { increment: earnedProfit } } : {}),
              }
            : {}),
          experience: { increment: xpCredited },
          rpgState: serializeRpgState(casinoXp.nextState),
        },
      });

      if (credit > 0n) {
        await this.txRepo.create(
          {
            profileId: prof.id,
            groupJid: input.groupJid,
            userJid: normUser,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.GAME_REWARD,
            amount: credit,
            balanceBefore: prof.moneyBalance,
            balanceAfter: updated.moneyBalance,
            correlationId,
            note: input.note,
          },
          tx,
        );
      }

      const settledProfile = await applyIncomePolicyInTx({
        tx,
        profile: updated,
        grossIncome: earnedProfit,
        correlationId,
        txRepo: this.txRepo,
        now: new Date(nowMs),
      });
      return { newBalance: settledProfile.moneyBalance, xpCredited };
    });
  }

  protected async refundEscrowedBet(
    groupJid: string,
    userJid: string,
    refund: bigint,
    note: string,
  ): Promise<bigint> {
    if (refund <= 0n) return 0n;
    const normUser = normalizeUserJid(userJid);
    const correlationId = generateCorrelationId();
    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, normUser);
      const prof = await this.profileRepo.findOrCreate(groupJid, normUser, tx);
      const credit = clampMoneyCredit(prof.moneyBalance, refund);
      if (credit <= 0n) return prof.moneyBalance;
      const updated = await tx.groupMemberProfile.update({
        where: { id: prof.id },
        data: { moneyBalance: { increment: credit } },
      });
      await this.txRepo.create(
        {
          profileId: prof.id,
          groupJid,
          userJid: normUser,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.GAME_REWARD,
          amount: credit,
          balanceBefore: prof.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note,
        },
        tx,
      );
      return updated.moneyBalance;
    });
  }

  protected enqueueEscrowRefund(groupJid: string, userJid: string, refund: bigint, note: string): void {
    if (refund <= 0n) return;
    const p = this.refundEscrowedBet(groupJid, userJid, refund, note)
      .then(() => undefined)
      .catch((error: unknown) => {
        logger.warn({ err: error, groupJid, userJid, note }, "Casino escrow auto-refund skipped");
      })
      .finally(() => {
        this.pendingRefunds.delete(p);
      });
    this.pendingRefunds.add(p);
  }

  protected async sweepAndRefund(nowMs: number): Promise<void> {
    this.sweep(nowMs);
    await this.flushPendingRefunds();
  }
}
