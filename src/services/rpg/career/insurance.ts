import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { formatRupiah } from "../../../utils/currency";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { creditTreasuryInTx } from "../autoWealthTax";
import { INSURANCE_CATALOG, INSURANCE_MAP, type InsuranceSpec, type InsuranceType } from "../careerPrestigeCatalog";
import { getRemainingJailMs, getRemainingUgdMs, parseRpgState, serializeRpgState, withInsuranceUntil } from "../rpgState";
import type { InsuranceOverview } from "./career.types";
import { Loan } from "./loan";

export abstract class Insurance extends Loan {
  async getInsuranceOverview(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<InsuranceOverview> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);
    const nowMs = now.getTime();

    return {
      items: INSURANCE_CATALOG.map((spec) => ({
        spec,
        remainingMs: Math.max(0, state.insurances[spec.id] - nowMs),
      })),
      jailRemainingMs: getRemainingJailMs(state, nowMs),
      ugdRemainingMs: getRemainingUgdMs(state, nowMs),
      moneyBalance: profile.moneyBalance,
    };
  }

  async buyInsurance(
    groupJid: string,
    userJid: string,
    rawType: string,
    now: Date = new Date(),
  ): Promise<{ spec: InsuranceSpec; expiresAt: number; currentMoney: bigint }> {
    const key = rawType.trim().toLowerCase() as InsuranceType;
    const spec = INSURANCE_MAP.get(key);
    if (!spec) {
      throw new AppUserError("Paket asuransi tersedia: brankas, bpjs, pengacara.");
    }

    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      if (spec.id === "pengacara" && getRemainingJailMs(state, nowMs) > 0) {
        throw new AppUserError(
          "Tidak bisa membeli *Pengacara Elit* saat kamu sudah berada di penjara! Asuransi wajib dibeli sebelum tertangkap. Bayar jaminan lewat *.bebaspenjara* atau tunggu bebas.",
        );
      }
      if (spec.id === "bpjs" && getRemainingUgdMs(state, nowMs) > 0) {
        throw new AppUserError(
          "Tidak bisa membeli *BPJS Sultan VIP* saat kamu sudah dirawat di UGD! Asuransi wajib dibeli sebelum sakit. Gunakan *.bebasugd* atau tunggu pulih.",
        );
      }

      if (profile.moneyBalance < spec.price) {
        throw new AppUserError(
          `Dompet tidak cukup! Harga *${spec.name}* = ${formatRupiah(spec.price)}, dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const baseStart = Math.max(nowMs, state.insurances[spec.id]);
      const expiresAt = baseStart + spec.durationMs;
      const nextState = withInsuranceUntil(state, spec.id, expiresAt);

      const res = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: spec.price } },
        data: {
          moneyBalance: { decrement: spec.price },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (res.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup membeli asuransi.");
      }

      await creditTreasuryInTx(tx, groupJid, spec.price / 2n);

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -spec.price,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `buy_insurance:${spec.id}`,
        },
        tx,
      );

      return { spec, expiresAt, currentMoney: updated.moneyBalance };
    });
  }

  async buyAllInsurances(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<{
    specs: InsuranceSpec[];
    totalCost: bigint;
    expiresAtByType: Record<InsuranceType, number>;
    currentMoney: bigint;
  }> {
    const specs = [...INSURANCE_CATALOG];
    let totalCost = 0n;
    for (const spec of specs) {
      totalCost += spec.price;
    }

    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      let nextState = parseRpgState(profile.rpgState);
      if (getRemainingJailMs(nextState, nowMs) > 0 || getRemainingUgdMs(nextState, nowMs) > 0) {
        throw new AppUserError(
          "Tidak bisa membeli paket semua asuransi saat kamu sedang di penjara atau UGD! Selesaikan masa tahanan/perawatan terlebih dahulu.",
        );
      }
      if (profile.moneyBalance < totalCost) {
        throw new AppUserError(
          `Dompet tidak cukup! Harga paket semua asuransi (${String(specs.length)} polis) = ${formatRupiah(totalCost)}, dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const expiresAtByType = {} as Record<InsuranceType, number>;
      for (const spec of specs) {
        const baseStart = Math.max(nowMs, nextState.insurances[spec.id]);
        const expiresAt = baseStart + spec.durationMs;
        expiresAtByType[spec.id] = expiresAt;
        nextState = withInsuranceUntil(nextState, spec.id, expiresAt);
      }

      const res = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: totalCost } },
        data: {
          moneyBalance: { decrement: totalCost },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (res.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup membeli paket asuransi.");
      }

      await creditTreasuryInTx(tx, groupJid, totalCost / 2n);

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -totalCost,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: "buy_insurance:all",
        },
        tx,
      );

      return { specs, totalCost, expiresAtByType, currentMoney: updated.moneyBalance };
    });
  }
}
