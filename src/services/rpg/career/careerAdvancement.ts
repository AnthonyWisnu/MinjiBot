import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertPlayerFree } from "../economy/playerStatus.guard";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { formatRupiah } from "../../../utils/currency";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { resolveEffectiveLevel } from "../../member/level.service";
import {
  CAREER_MAP,
  CAREER_MAX_LEVEL,
  getRequiredShiftsForPromotion,
  type CareerSpec,
} from "../careerPrestigeCatalog";
import { parseRpgState, serializeRpgState, withCareer } from "../rpgState";
import { WorkShift } from "./workShift";

export abstract class CareerAdvancement extends WorkShift {
  async promoteCareer(
    groupJid: string,
    userJid: string,
  ): Promise<{ spec: CareerSpec; newLevel: number; costPaid: bigint; currentMoney: bigint }> {
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, Date.now(), "mengajukan promosi karir");
      const spec = state.career ? CAREER_MAP.get(state.career.jobId) : undefined;
      if (!state.career || !spec) {
        throw new AppUserError("Kamu belum punya profesi. Lamar dulu di .karir!");
      }
      const playerLevel = resolveEffectiveLevel(profile);
      if (playerLevel < spec.minLevel) {
        throw new AppUserError(
          `Promosi *${spec.title}* membutuhkan minimal *Level ${String(spec.minLevel)}* (levelmu saat ini Lv.${String(playerLevel)}). Naikkan level via *.levelup* dulu!`,
        );
      }
      if (state.career.level >= CAREER_MAX_LEVEL) {
        throw new AppUserError(
          `Jabatan *${spec.title}* sudah di level maksimal (Lv.${String(CAREER_MAX_LEVEL)}). Coba lamar profesi lebih tinggi di .karir!`,
        );
      }

      const requiredShifts = getRequiredShiftsForPromotion(state.career.level);
      if (state.career.shiftsDone < requiredShifts) {
        throw new AppUserError(
          `Promosi ke Lv.${String(state.career.level + 1)} membutuhkan minimal *${String(requiredShifts)} shift* selesai (progresmu: ${String(state.career.shiftsDone)}/${String(requiredShifts)} shift). Selesaikan shift lewat *.shift* dulu!`,
        );
      }

      const cost = spec.promoteCostPerLevel * BigInt(state.career.level);
      if (profile.moneyBalance < cost) {
        throw new AppUserError(
          `Dompet tidak cukup! Biaya promosi ke Lv.${String(state.career.level + 1)} = ${formatRupiah(cost)}, dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const nextLevel = state.career.level + 1;
      const nextState = withCareer(state, { ...state.career, level: nextLevel });
      const res = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: cost } },
        data: {
          moneyBalance: { decrement: cost },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (res.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup saat promosi karir.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -cost,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `career_promote:${spec.id}:lv${String(nextLevel)}`,
        },
        tx,
      );

      return { spec, newLevel: nextLevel, costPaid: cost, currentMoney: updated.moneyBalance };
    });
  }

  async resignCareer(groupJid: string, userJid: string): Promise<string> {
    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, Date.now(), "mengundurkan diri dari profesi");
      const spec = state.career ? CAREER_MAP.get(state.career.jobId) : undefined;
      if (!state.career || !spec) {
        throw new AppUserError("Kamu sedang tidak bekerja di profesi mana pun.");
      }

      const nextState = withCareer(state, null);
      await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: { rpgState: serializeRpgState(nextState) },
      });

      return spec.title;
    });
  }
}
