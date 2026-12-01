import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertAccountMinAge } from "../economy/p2pSecurity.guard";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { clampMoneyCredit, formatRupiah, percentOfBigInt } from "../../../utils/currency";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { resolveEffectiveLevel } from "../../member/level.service";
import { resolveRank } from "../../member/rank.service";
import { PINJOL_DUE_MS, PINJOL_INTEREST_PERCENT, PINJOL_MIN_AMOUNT } from "../careerPrestigeCatalog";
import { P2P_MIN_LEVEL } from "../economy/p2pSecurity.guard";
import { getLoanCollateralLimit } from "../economy/pinjol.service";
import { getLoanTotalDue } from "../netWorth";
import { parseRpgState, serializeRpgState, withLoan, type MemberRpgState } from "../rpgState";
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
        totalDue: 0n,
        overdue: false,
        remainingMs: 0,
        rank,
        maxBorrowLimit,
        moneyBalance: profile.moneyBalance,
      };
    }

    const principal = BigInt(state.loan.principal);
    const interest = BigInt(state.loan.interest);
    const nowMs = now.getTime();
    const overdue = nowMs > state.loan.dueAt;

    return {
      active: true,
      principal,
      interest,
      totalDue: principal + interest,
      overdue,
      remainingMs: overdue ? 0 : state.loan.dueAt - nowMs,
      rank,
      maxBorrowLimit,
      moneyBalance: profile.moneyBalance,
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
      if (state.loan) {
        throw new AppUserError(
          `Kamu masih punya tagihan pinjol sebesar ${formatRupiah(getLoanTotalDue(state))}. Lunasi dulu lewat .bayarutang!`,
        );
      }

      const maxLimit = getLoanCollateralLimit(profile, now);
      if (maxLimit === 0n) {
        const effectiveLevel = resolveEffectiveLevel(profile);
        const hasCollateral =
          state.career !== null || Object.values(state.properties).some((qty) => qty > 0);
        throw new AppUserError(
          `Pinjol (.pinjam) membutuhkan minimal *Lv.${String(P2P_MIN_LEVEL)}* dan kolateral (Karir atau Properti).\nProgres saat ini: Lv.${String(effectiveLevel)}/${String(P2P_MIN_LEVEL)} | Kolateral: ${hasCollateral ? "Terpenuhi" : "Belum punya (.lamar / .beliproperti)"}.`,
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
          type: MemberTransactionType.BANK_WITHDRAW,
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
      };
    });
  }

  async repayLoan(
    groupJid: string,
    userJid: string,
    amountOrAll: bigint | "all",
  ): Promise<LoanActionResult> {
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      if (!state.loan) {
        throw new AppUserError("Kamu tidak memiliki utang pinjol. Mantap, bebas utang!");
      }

      const totalDue = getLoanTotalDue(state);
      const desired =
        amountOrAll === "all"
          ? totalDue < profile.moneyBalance
            ? totalDue
            : profile.moneyBalance
          : amountOrAll < totalDue
            ? amountOrAll
            : totalDue;

      if (desired <= 0n) {
        throw new AppUserError("Dompetmu kosong, tidak bisa membayar utang saat ini.");
      }
      if (profile.moneyBalance < desired) {
        throw new AppUserError(
          `Saldo dompet tidak cukup! Dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const remaining = totalDue - desired;
      let nextState: MemberRpgState;
      if (remaining <= 0n) {
        nextState = withLoan(state, null);
      } else {
        const oldInterest = BigInt(state.loan.interest);
        const interestPaid = desired < oldInterest ? desired : oldInterest;
        const principalPaid = desired - interestPaid;
        nextState = withLoan(state, {
          ...state.loan,
          principal: (BigInt(state.loan.principal) - principalPaid).toString(),
          interest: (oldInterest - interestPaid).toString(),
        });
      }

      const res = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: desired } },
        data: {
          moneyBalance: { decrement: desired },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (res.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup saat membayar utang.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.BANK_DEPOSIT,
          amount: -desired,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: remaining <= 0n ? "pinjol_paid_full" : "pinjol_partial",
        },
        tx,
      );

      return {
        action: "repay",
        amount: desired,
        totalDebtRemaining: remaining,
        dueAt: state.loan.dueAt,
        currentMoney: updated.moneyBalance,
      };
    });
  }
}
