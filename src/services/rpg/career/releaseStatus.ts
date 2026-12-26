import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { formatRupiah } from "../../../utils/currency";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { creditTreasuryInTx } from "../autoWealthTax";
import { computeJailBailCost, computeUgdReleaseCost } from "../careerPrestigeCatalog";
import {
  getRemainingJailMs,
  getRemainingUgdMs,
  isInsuranceActive,
  MAX_PLAYER_HP,
  parseRpgState,
  serializeRpgState,
  withHp,
  type MemberRpgState,
} from "../rpgState";
import type { ReleaseStatusResult } from "./career.types";
import { Insurance } from "./insurance";

export abstract class ReleaseStatus extends Insurance {
  async releaseFromJail(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<ReleaseStatusResult> {
    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const remainingJailMs = getRemainingJailMs(state, nowMs);
      if (remainingJailMs <= 0) {
        throw new AppUserError("Kamu sedang tidak berada di dalam penjara.");
      }

      const hasLawyer = isInsuranceActive(state, "pengacara", nowMs);
      const cost = hasLawyer ? 0n : computeJailBailCost(remainingJailMs);
      const totalFunds = profile.moneyBalance + profile.bankBalance;
      if (cost > 0n && totalFunds < cost) {
        throw new AppUserError(
          `Uang tebusan penjara ${formatRupiah(cost)}, total saldo (Dompet ${formatRupiah(profile.moneyBalance)} + ATM ${formatRupiah(profile.bankBalance)}) hanya ${formatRupiah(totalFunds)}.`,
        );
      }

      const walletPaid =
        cost > 0n ? (profile.moneyBalance >= cost ? cost : profile.moneyBalance) : 0n;
      const bankPaid = cost - walletPaid;

      const nextState: MemberRpgState = { ...state, jailedUntil: 0 };
      if (cost > 0n) {
        const res = await tx.groupMemberProfile.updateMany({
          where: {
            id: profile.id,
            ...(walletPaid > 0n ? { moneyBalance: { gte: walletPaid } } : {}),
            ...(bankPaid > 0n ? { bankBalance: { gte: bankPaid } } : {}),
          },
          data: {
            ...(walletPaid > 0n ? { moneyBalance: { decrement: walletPaid } } : {}),
            ...(bankPaid > 0n ? { bankBalance: { decrement: bankPaid } } : {}),
            rpgState: serializeRpgState(nextState),
          },
        });
        if (res.count === 0) {
          throw new AppUserError("Saldo dompet/ATM tidak cukup membayar tebusan.");
        }
        await creditTreasuryInTx(tx, groupJid, cost);
      } else {
        await tx.groupMemberProfile.update({
          where: { id: profile.id },
          data: { rpgState: serializeRpgState(nextState) },
        });
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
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
            note: "jail_bail",
          },
          tx,
        );
      }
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
            note: "jail_bail_bank_autodebit",
          },
          tx,
        );
      }

      return {
        kind: "jail",
        coveredByInsurance: hasLawyer,
        costPaid: cost,
        walletPaid,
        bankPaid,
        currentMoney: updated.moneyBalance,
        currentBank: updated.bankBalance,
      };
    });
  }

  async releaseFromUgd(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<ReleaseStatusResult> {
    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const remainingUgdMs = getRemainingUgdMs(state, nowMs);
      if (remainingUgdMs <= 0) {
        throw new AppUserError("Kamu sedang sehat dan tidak dirawat di UGD.");
      }

      const hasBpjs = isInsuranceActive(state, "bpjs", nowMs);
      const cost = hasBpjs ? 0n : computeUgdReleaseCost(remainingUgdMs);
      const totalFunds = profile.moneyBalance + profile.bankBalance;
      if (cost > 0n && totalFunds < cost) {
        throw new AppUserError(
          `Biaya rawat VIP keluar UGD ${formatRupiah(cost)}, total saldo (Dompet ${formatRupiah(profile.moneyBalance)} + ATM ${formatRupiah(profile.bankBalance)}) hanya ${formatRupiah(totalFunds)}.`,
        );
      }

      const walletPaid =
        cost > 0n ? (profile.moneyBalance >= cost ? cost : profile.moneyBalance) : 0n;
      const bankPaid = cost - walletPaid;

      const nextState: MemberRpgState = withHp({ ...state, ugdUntil: 0 }, MAX_PLAYER_HP);
      if (cost > 0n) {
        const res = await tx.groupMemberProfile.updateMany({
          where: {
            id: profile.id,
            ...(walletPaid > 0n ? { moneyBalance: { gte: walletPaid } } : {}),
            ...(bankPaid > 0n ? { bankBalance: { gte: bankPaid } } : {}),
          },
          data: {
            ...(walletPaid > 0n ? { moneyBalance: { decrement: walletPaid } } : {}),
            ...(bankPaid > 0n ? { bankBalance: { decrement: bankPaid } } : {}),
            rpgState: serializeRpgState(nextState),
          },
        });
        if (res.count === 0) {
          throw new AppUserError("Saldo dompet/ATM tidak cukup membayar biaya UGD VIP.");
        }
        await creditTreasuryInTx(tx, groupJid, cost);
      } else {
        await tx.groupMemberProfile.update({
          where: { id: profile.id },
          data: { rpgState: serializeRpgState(nextState) },
        });
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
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
            note: "ugd_vip_release",
          },
          tx,
        );
      }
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
            note: "ugd_vip_release_bank_autodebit",
          },
          tx,
        );
      }

      return {
        kind: "ugd",
        coveredByInsurance: hasBpjs,
        costPaid: cost,
        walletPaid,
        bankPaid,
        currentMoney: updated.moneyBalance,
        currentBank: updated.bankBalance,
      };
    });
  }
}
