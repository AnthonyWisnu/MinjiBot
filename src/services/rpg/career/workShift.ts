import { applyIncomePolicyInTx } from "../economy/incomePolicy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { clampMoneyCredit, formatRemainingDuration } from "../../../utils/currency";
import { toWibDateKey } from "../../../utils/wibDate";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { capXpBoost } from "../../member/economy/xpBoost.policy";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { resolveEffectiveLevel } from "../../member/level.service";
import {
  applyPrestigeMoneyBoost,
  applyPrestigeXpBoost,
  CAREER_DAILY_SHIFT_CAP,
  CAREER_MAP,
  CAREER_SHIFT_COOLDOWN_MS,
} from "../careerPrestigeCatalog";
import {
  getDailyActivityForDay,
  getRemainingCooldownMs,
  getRemainingJailMs,
  getRemainingUgdMs,
  parseRpgState,
  serializeRpgState,
  withCareer,
  withDailyActivityUpdated,
  withUpdatedCooldown,
} from "../rpgState";
import type { CareerShiftResult } from "./career.types";
import { applyDebtCollectorSeizure } from "../economy/pinjol.service";
import { CareerOverviewService } from "./careerOverview";

export abstract class WorkShift extends CareerOverviewService {
  async workShift(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<CareerShiftResult> {
    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const spec = state.career ? CAREER_MAP.get(state.career.jobId) : undefined;
      if (!state.career || !spec) {
        throw new AppUserError(
          "Kamu belum punya profesi! Lihat daftar lowongan di .karir lalu lamar dengan .lamar <profesi>.",
        );
      }
      const playerLevel = resolveEffectiveLevel(profile);
      if (playerLevel < spec.minLevel) {
        throw new AppUserError(
          `Profesi *${spec.title}* membutuhkan minimal *Level ${String(spec.minLevel)}* (levelmu saat ini Lv.${String(playerLevel)}). Naikkan level via *.levelup* atau *.resign* untuk melamar profesi sesuai levelmu!`,
        );
      }

      const jailMs = getRemainingJailMs(state, nowMs);
      if (jailMs > 0) {
        throw new AppUserError(
          `Kamu sedang di penjara (${formatRemainingDuration(jailMs)} lagi). Gunakan .bebaspenjara!`,
        );
      }
      const ugdMs = getRemainingUgdMs(state, nowMs);
      if (ugdMs > 0) {
        throw new AppUserError(
          `Kamu sedang dirawat di UGD (${formatRemainingDuration(ugdMs)} lagi). Gunakan .bebasugd!`,
        );
      }

      const todayKey = toWibDateKey(now);
      const activityToday = getDailyActivityForDay(state, todayKey);
      if (activityToday.shiftCount >= CAREER_DAILY_SHIFT_CAP) {
        throw new AppUserError(
          `Batas maksimal *${String(CAREER_DAILY_SHIFT_CAP)} shift/hari* (reset 00:00 WIB) sudah tercapai! Lanjutkan penghasilan lewat *.kerja*, *.ladang*, atau investasi.`,
        );
      }

      const cdMs = getRemainingCooldownMs(state, "career_shift", CAREER_SHIFT_COOLDOWN_MS, nowMs);
      if (cdMs > 0) {
        throw new AppUserError(
          `Shift kerja berikutnya siap dalam ${formatRemainingDuration(cdMs)}.`,
        );
      }

      const levelMult = BigInt(100 + (state.career.level - 1) * 15);
      const baseWithJobLvl = (spec.basePay * levelMult) / 100n;
      const grossMoney = applyPrestigeMoneyBoost(baseWithJobLvl, state.prestige);
      const xpPerJobLevel = Math.max(15, Math.round(spec.baseXp * 0.1));
      const baseXp = spec.baseXp + (state.career.level - 1) * xpPerJobLevel;
      const xpEarned = capXpBoost(baseXp, applyGroupXpEvent(
        groupJid,
        applyPrestigeXpBoost(baseXp, state.prestige),
        nowMs,
      ), state.legacyStars);
      const pointsEarned = spec.basePoints + (state.career.level - 1) * 4;

      const seized = applyDebtCollectorSeizure(state, grossMoney, nowMs);
      const moneyCredit = clampMoneyCredit(profile.moneyBalance, seized.netIncome);

      let nextState = withCareer(seized.nextState, {
        ...state.career,
        shiftsDone: state.career.shiftsDone + 1,
      });
      nextState = withDailyActivityUpdated(nextState, todayKey, { shiftCount: 1 });
      nextState = withUpdatedCooldown(nextState, "career_shift", nowMs);

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          moneyBalance: { increment: moneyCredit },
          totalMoneyEarned: { increment: moneyCredit },
          experience: { increment: xpEarned },
          pointsBalance: { increment: pointsEarned },
          totalPointsEarned: { increment: pointsEarned },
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
            type: MemberTransactionType.RPG_EARN,
            amount: moneyCredit,
            balanceBefore: profile.moneyBalance,
            balanceAfter: updated.moneyBalance,
            correlationId,
            note: `career_shift:${spec.id}:lv${String(state.career.level)}`,
          },
          tx,
        );
      }

      const settledProfile = await applyIncomePolicyInTx({
        tx, profile: updated, grossIncome: moneyCredit, correlationId: correlationId,
        txRepo: this.txRepo, now: now, debtAlreadySettled: true,
      });
      return {
        spec,
        careerLevel: state.career.level,
        moneyEarned: moneyCredit,
        xpEarned,
        pointsEarned,
        debtSeized: seized.debtSeized,
        remainingDebt: seized.remainingDebt,
        currentMoney: settledProfile.moneyBalance,
      };
    });
  }
}
