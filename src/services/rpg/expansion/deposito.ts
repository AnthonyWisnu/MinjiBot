import { applyIncomePolicyInTx } from "../economy/incomePolicy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertPlayerFree } from "../economy/playerStatus.guard";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { clampMoneyCredit, formatRupiah } from "../../../utils/currency";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { resolveDepositoBreakdown } from "../netWorth";
import { DEPOSITO_DAILY_INTEREST_PERCENT, DEPOSITO_MAX_PRINCIPAL, DEPOSITO_MIN_AMOUNT } from "../rpgExpansionCatalog";
import { creditTreasuryInTx, settlePendingWealthTaxFromInflowInTx } from "../autoWealthTax";
import { parseRpgState, serializeRpgState, withDeposito } from "../rpgState";
import type { DepositoInfo, DepositoOpenResult, DepositoWithdrawResult } from "./expansion.types";
import { Salary } from "./salary";

export abstract class Deposito extends Salary {
  async getDepositoInfo(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<DepositoInfo> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);
    const breakdown = resolveDepositoBreakdown(state, now.getTime());
    return {
      ...breakdown,
      moneyBalance: profile.moneyBalance,
    };
  }

  async openDeposito(
    groupJid: string,
    userJid: string,
    amountOrAll: bigint | "all",
    now: Date = new Date(),
  ): Promise<DepositoOpenResult> {
    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, nowMs, "membuka deposito");
      if (state.deposito) {
        throw new AppUserError(
          "Kamu masih punya deposito aktif! Cairkan dulu pakai .cairdeposito sebelum membuka deposito baru.",
        );
      }

      const amount =
        amountOrAll === "all"
          ? profile.moneyBalance > DEPOSITO_MAX_PRINCIPAL
            ? DEPOSITO_MAX_PRINCIPAL
            : profile.moneyBalance
          : amountOrAll;
      if (amount < DEPOSITO_MIN_AMOUNT) {
        throw new AppUserError(
          `Minimal setoran deposito adalah ${formatRupiah(DEPOSITO_MIN_AMOUNT)}.`,
        );
      }
      if (amount > DEPOSITO_MAX_PRINCIPAL) {
        throw new AppUserError(
          `Maksimal pokok deposito adalah ${formatRupiah(DEPOSITO_MAX_PRINCIPAL)} agar ekonomi grup tetap seimbang.`,
        );
      }
      if (profile.moneyBalance < amount) {
        throw new AppUserError(
          `Saldo dompet tidak cukup! Dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const nextState = withDeposito(state, {
        principal: amount.toString(),
        depositedAt: nowMs,
        ratePercent: DEPOSITO_DAILY_INTEREST_PERCENT,
      });

      const res = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: amount } },
        data: {
          moneyBalance: { decrement: amount },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (res.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup saat membuka deposito.");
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
          note: `open_deposito:${String(DEPOSITO_DAILY_INTEREST_PERCENT)}pct`,
        },
        tx,
      );

      const settledProfile = await applyIncomePolicyInTx({
        tx, profile: updated, grossIncome: 0n, correlationId: correlationId,
        txRepo: this.txRepo, now: now,
      });
      return {
        principal: amount,
        ratePercent: DEPOSITO_DAILY_INTEREST_PERCENT,
        currentMoney: settledProfile.moneyBalance,
      };
    });
  }

  async withdrawDeposito(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<DepositoWithdrawResult> {
    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, nowMs, "mencairkan deposito");
      const breakdown = resolveDepositoBreakdown(state, nowMs);
      if (!breakdown.active) {
        throw new AppUserError(
          "Kamu tidak punya deposito aktif. Buka deposito dulu dengan .deposito <jumlah>.",
        );
      }

      const baseNextState = withDeposito(state, null);
      const principalAfterPenalty =
        breakdown.principal > breakdown.earlyPenalty
          ? breakdown.principal - breakdown.earlyPenalty
          : 0n;
      const pendingSettle = await settlePendingWealthTaxFromInflowInTx({
        tx,
        profileId: profile.id,
        groupJid,
        userJid,
        grossInflow: breakdown.accruedInterest,
        walletBefore: profile.moneyBalance,
        state: baseNextState,
        correlationId,
        txRepo: this.txRepo,
      });

      const netInterest = pendingSettle.netInflow;
      const totalPayout = principalAfterPenalty + netInterest;
      const credit = clampMoneyCredit(profile.moneyBalance, totalPayout);
      const nextState = pendingSettle.nextState;

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          moneyBalance: { increment: credit },
          ...(netInterest > 0n ? { totalMoneyEarned: { increment: netInterest } } : {}),
          rpgState: serializeRpgState(nextState),
        },
      });

      if (breakdown.earlyPenalty > 0n) {
        await creditTreasuryInTx(tx, groupJid, breakdown.earlyPenalty);
      }

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.BANK_WITHDRAW,
          amount: credit,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `withdraw_deposito:${String(breakdown.daysHeld)}d`,
        },
        tx,
      );

      const settledProfile = await applyIncomePolicyInTx({
        tx, profile: updated, grossIncome: netInterest, correlationId, txRepo: this.txRepo, now, pendingTaxAlreadySettled: true,
      });

      return {
        principal: breakdown.principal,
        daysHeld: breakdown.daysHeld,
        interest: breakdown.accruedInterest,
        earlyPenalty: breakdown.earlyPenalty,
        totalReceived: credit,
        currentMoney: settledProfile.moneyBalance,
      };
    });
  }
}
