import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertAccountMinAge } from "../economy/p2pSecurity.guard";
import { assertPlayerFree } from "../economy/playerStatus.guard";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import {
  clampMoneyCredit,
  formatRupiah,
  minBigInt,
  percentOfBigInt,
} from "../../../utils/currency";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { resolveEffectiveLevel } from "../../member/level.service";
import { resolveRank } from "../../member/rank.service";
import {
  PINJOL_COLLATERAL_MIN_CAREER_LEVEL,
  PINJOL_DUE_MS,
  PINJOL_INTEREST_PERCENT,
  PINJOL_MIN_AMOUNT,
} from "../careerPrestigeCatalog";
import { P2P_MIN_LEVEL } from "../economy/p2pSecurity.guard";
import { getLoanCollateralLimit, hasPinjolCollateral } from "../economy/pinjol.service";
import { computeLoanLateFee, getLoanTotalDue } from "../netWorth";
import {
  getPendingWealthTax,
  parseRpgState,
  serializeRpgState,
  withLoan,
  type MemberRpgState,
} from "../rpgState";
import type { LoanOverview, LoanActionResult } from "./career.types";
import { StartupDividend } from "./startupDividend";

export abstract class Loan extends StartupDividend {
  async getLoanOverview(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<LoanOverview> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);
    const rank = resolveRank(profile.experience);
    const maxBorrowLimit = getLoanCollateralLimit(profile, now);

    if (!state.loan) {
      return {
        active: false,
        principal: 0n,
        interest: 0n,
        lateFee: 0n,
        overdueDays: 0,
        totalDue: 0n,
        overdue: false,
        remainingMs: 0,
        rank,
        maxBorrowLimit,
        moneyBalance: profile.moneyBalance,
        bankBalance: profile.bankBalance,
      };
    }

    const principal = BigInt(state.loan.principal);
    const interest = BigInt(state.loan.interest);
    const nowMs = now.getTime();
    const overdue = nowMs > state.loan.dueAt;
    const { overdueDays, lateFee } = computeLoanLateFee(state.loan, nowMs);

    return {
      active: true,
      principal,
      interest,
      lateFee,
      overdueDays,
      totalDue: principal + interest + lateFee,
      overdue,
      remainingMs: overdue ? 0 : state.loan.dueAt - nowMs,
      rank,
      maxBorrowLimit,
      moneyBalance: profile.moneyBalance,
      bankBalance: profile.bankBalance,
    };
  }

  async borrowLoan(
    groupJid: string,
    userJid: string,
    amount: bigint,
    now: Date = new Date(),
  ): Promise<LoanActionResult> {
    if (amount < PINJOL_MIN_AMOUNT) {
      throw new AppUserError(`Minimal pinjaman adalah ${formatRupiah(PINJOL_MIN_AMOUNT)}.`);
    }

    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      assertAccountMinAge(profile, nowMs);
      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, nowMs, "mengajukan pinjaman");
      if (state.loan) {
        throw new AppUserError(
          `Kamu masih punya tagihan pinjol sebesar ${formatRupiah(getLoanTotalDue(state, nowMs))}. Lunasi dulu lewat *.bayarutang*!`,
        );
      }

      const pendingTax = getPendingWealthTax(state);
      if (pendingTax > 0n) {
        throw new AppUserError(
          `Kamu masih memiliki tunggakan Pajak Kekayaan sebesar ${formatRupiah(pendingTax)}. Lunasi dulu sebelum mengajukan pinjaman baru!`,
        );
      }

      const maxLimit = getLoanCollateralLimit(profile, now);
      if (maxLimit === 0n) {
        const effectiveLevel = resolveEffectiveLevel(profile);
        const hasCollateral = hasPinjolCollateral(state);
        throw new AppUserError(
          `Pinjol (.pinjam) membutuhkan minimal *Lv.${String(P2P_MIN_LEVEL)}* dan kolateral (Karir minimal Lv.${String(PINJOL_COLLATERAL_MIN_CAREER_LEVEL)} atau minimal 1 Properti).\nProgres saat ini: Lv.${String(effectiveLevel)}/${String(P2P_MIN_LEVEL)} | Kolateral: ${hasCollateral ? "Terpenuhi" : "Belum punya (.promosi / .beliproperti)"}.`,
        );
      }
      if (amount > maxLimit) {
        throw new AppUserError(
          `Limit pinjaman berdasarkan kolateral maksimal ${formatRupiah(maxLimit)}.`,
        );
      }

      const interest = percentOfBigInt(amount, PINJOL_INTEREST_PERCENT);
      const dueAt = nowMs + PINJOL_DUE_MS;
      const credit = clampMoneyCredit(profile.moneyBalance, amount);
      if (credit < amount) throw new AppUserError("Dompet tidak memiliki ruang untuk seluruh pinjaman.");
      const nextState = withLoan(state, {
        principal: amount.toString(),
        interest: interest.toString(),
        borrowedAt: nowMs,
        dueAt,
      });

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          moneyBalance: { increment: credit },
          rpgState: serializeRpgState(nextState),
        },
      });

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_EARN,
          amount: credit,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `pinjol_borrow:${String(PINJOL_INTEREST_PERCENT)}pct`,
        },
        tx,
      );

      return {
        action: "borrow",
        amount: credit,
        totalDebtRemaining: amount + interest,
        dueAt,
        currentMoney: updated.moneyBalance,
        currentBank: updated.bankBalance,
      };
    });
  }

  async repayLoan(
    groupJid: string,
    userJid: string,
    amountOrAll: bigint | "all",
    now: Date = new Date(),
  ): Promise<LoanActionResult> {
    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      if (!state.loan) {
        throw new AppUserError("Kamu tidak memiliki utang pinjol. Mantap, bebas utang!");
      }

      const { effectiveDays, lateFee } = computeLoanLateFee(state.loan, nowMs);
      const totalDue = BigInt(state.loan.principal) + BigInt(state.loan.interest) + lateFee;
      const totalAvailable = profile.bankBalance + profile.moneyBalance;
      const desired =
        amountOrAll === "all"
          ? minBigInt(totalDue, totalAvailable)
          : minBigInt(amountOrAll, totalDue);

      if (desired <= 0n) {
        throw new AppUserError("Saldo Bank dan Dompetmu kosong, tidak bisa membayar utang saat ini.");
      }
      if (totalAvailable < desired) {
        throw new AppUserError(
          `Total saldo Bank + Dompet tidak cukup! Butuh ${formatRupiah(desired)}, total saldomu ${formatRupiah(totalAvailable)} (Bank: ${formatRupiah(profile.bankBalance)} | Dompet: ${formatRupiah(profile.moneyBalance)}).`,
        );
      }

      // Potong dari Bank/ATM terlebih dahulu, lalu sisa dari Dompet
      const bankPaid = minBigInt(profile.bankBalance, desired);
      const walletPaid = desired - bankPaid;

      const remaining = totalDue - desired;
      let nextState: MemberRpgState;
      if (remaining <= 0n) {
        nextState = withLoan(state, null);
      } else {
        const accruedInterest = BigInt(state.loan.interest) + lateFee;
        const interestPaid = desired < accruedInterest ? desired : accruedInterest;
        const principalPaid = desired - interestPaid;
        const nextPrincipal = BigInt(state.loan.principal) - principalPaid;
        nextState = withLoan(state, {
          ...state.loan,
          principal: (nextPrincipal > 0n ? nextPrincipal : 0n).toString(),
          interest: (accruedInterest - interestPaid).toString(),
          ...(effectiveDays > 0 ? { lateFeeDaysSettled: effectiveDays } : {}),
        });
      }

      const res = await tx.groupMemberProfile.updateMany({
        where: {
          id: profile.id,
          ...(bankPaid > 0n ? { bankBalance: { gte: bankPaid } } : {}),
          ...(walletPaid > 0n ? { moneyBalance: { gte: walletPaid } } : {}),
        },
        data: {
          ...(bankPaid > 0n ? { bankBalance: { decrement: bankPaid } } : {}),
          ...(walletPaid > 0n ? { moneyBalance: { decrement: walletPaid } } : {}),
          rpgState: serializeRpgState(nextState),
        },
      });
      if (res.count === 0) {
        throw new AppUserError("Saldo Bank/Dompet tidak cukup saat membayar utang.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      const statusTag = remaining <= 0n ? "pinjol_paid_full" : "pinjol_partial";

      if (bankPaid > 0n) {
        await this.txRepo.create(
          {
            profileId: profile.id,
            groupJid,
            userJid,
            asset: MemberTransactionAsset.BANK,
            type: MemberTransactionType.RPG_LOSS,
            amount: -bankPaid,
            balanceBefore: profile.bankBalance,
            balanceAfter: updated.bankBalance,
            correlationId,
            note: `${statusTag}_bank`,
          },
          tx,
        );
      }

      if (walletPaid > 0n) {
        await this.txRepo.create(
          {
            profileId: profile.id,
            groupJid,
            userJid,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.RPG_LOSS,
            amount: -walletPaid,
            balanceBefore: profile.moneyBalance,
            balanceAfter: updated.moneyBalance,
            correlationId,
            note: statusTag,
          },
          tx,
        );
      }

      return {
        action: "repay",
        amount: desired,
        bankPaid,
        walletPaid,
        totalDebtRemaining: remaining,
        dueAt: state.loan.dueAt,
        currentMoney: updated.moneyBalance,
        currentBank: updated.bankBalance,
      };
    });
  }
}
