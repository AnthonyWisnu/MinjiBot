import { lockTenantRow } from "../../../../repositories/economyLocks.repository";
import { applyIncomePolicyInTx } from "../incomePolicy.service";
import { lockMemberProfilesInTx } from "../concurrencyLock.helper";
import { assertPlayerFree } from "../playerStatus.guard";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../../errors/appUserError";
import {
  clampMoneyCredit,
  formatRemainingDuration,
  formatRupiah,
  maxBigInt,
  minBigInt,
} from "../../../../utils/currency";
import { normalizeUserJid } from "../../../../utils/jid";
import { generateCorrelationId } from "../../../member/memberEconomy.service";
import { msUntilNextWibMidnight, toWibDateKey } from "../../../../utils/wibDate";
import {
  BANSOS_FREE_NET_WORTH_THRESHOLD,
  computeMemberNetWorthBreakdown,
  selectNonTop10NetWorthCandidates,
} from "../../netWorth";
import { parseRpgState, serializeRpgState, withUpdatedCooldown } from "../../rpgState";
import { DEFAULT_GROUP_TREASURY, BANSOS_POVERTY_BONUS } from "./rpgEconomy.constants";
import type { BansosResult } from "./rpgEconomy.types";
import { Robbery } from "./robbery";

export abstract class Bansos extends Robbery {
  async claimBansos(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<BansosResult> {
    const nowMs = now.getTime();
    const todayWibInt = Number.parseInt(toWibDateKey(now).replace(/-/g, ""), 10);
    const normUser = normalizeUserJid(userJid);
    const baseAid = BigInt(this.random.intBetween(50_000, 150_000));
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockTenantRow(tx, groupJid);
      await lockMemberProfilesInTx(tx, groupJid, normUser);
      const profile = await this.profileRepo.findOrCreate(groupJid, normUser, tx);
      const tenant = await tx.tenantGroup.findUnique({ where: { groupJid } });
      const currentTreasury = tenant?.treasuryBalance ?? DEFAULT_GROUP_TREASURY;
      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, nowMs, "mengambil bansos");

      if ((state.cooldowns.bansos_day ?? 0) === todayWibInt) {
        const waitMs = msUntilNextWibMidnight(now);
        throw new AppUserError(
          `Kamu sudah mengambil bansos hari ini! Reset berikutnya pukul 00:00 WIB (*${formatRemainingDuration(waitMs)}* lagi).`,
        );
      }

      const callerNetWorth = computeMemberNetWorthBreakdown(profile, now).netWorth;

      if (this.profileRepo.listAllByGroup) {
        const rawProfiles = await this.profileRepo.listAllByGroup(groupJid);
        if (rawProfiles.length > 0) {
          const mergedProfiles = rawProfiles.map((p) =>
            normalizeUserJid(p.userJid) === normUser ? profile : p,
          );
          const { candidates, top10Jids, topExcludedCount } = selectNonTop10NetWorthCandidates(
            mergedProfiles,
            [],
            now,
          );
          const callerEligible = candidates.some(
            (entry) => normalizeUserJid(entry.profile.userJid) === normUser,
          );
          if (
            callerNetWorth >= BANSOS_FREE_NET_WORTH_THRESHOLD &&
            !callerEligible &&
            top10Jids.has(normUser) &&
            candidates.length > 0
          ) {
            throw new AppUserError(
              `Kamu masuk jajaran Top ${String(topExcludedCount)} Sultan aktif grup ini (Total Kekayaan >= ${formatRupiah(BANSOS_FREE_NET_WORTH_THRESHOLD)}). Bansos harian Kas Negara diprioritaskan untuk warga di luar Top ${String(topExcludedCount)}.`,
            );
          }
        }
      }

      const povertyBonus = callerNetWorth < BANSOS_FREE_NET_WORTH_THRESHOLD;
      const netAid = baseAid + (povertyBonus ? BANSOS_POVERTY_BONUS : 0n);
      if (currentTreasury < netAid) {
        throw new AppUserError(
          `Saldo Kas Negara sedang tidak mencukupi (${formatRupiah(currentTreasury)}). Tunggu pemasukan pajak grup!`,
        );
      }
      const moneyGained = clampMoneyCredit(profile.moneyBalance, netAid);
      const treasuryUsed = minBigInt(currentTreasury, moneyGained);
      const nextTreasury = maxBigInt(0n, currentTreasury - treasuryUsed);
      const baseNext = withUpdatedCooldown(state, "bansos", nowMs);
      const nextState = {
        ...baseNext,
        cooldowns: { ...baseNext.cooldowns, bansos_day: todayWibInt },
      };

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          moneyBalance: { increment: moneyGained },
          totalMoneyEarned: { increment: moneyGained },
          experience: { increment: 25 },
          rpgState: serializeRpgState(nextState),
        },
      });

      if (tenant && treasuryUsed > 0n) {
        await tx.tenantGroup.update({
          where: { groupJid },
          data: { treasuryBalance: nextTreasury },
        });
      }

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid: normUser,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.BANSOS_REWARD,
          amount: moneyGained,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: "bansos_harian_kas_negara",
        },
        tx,
      );

      const settledProfile = await applyIncomePolicyInTx({
        tx,
        profile: updated,
        grossIncome: moneyGained,
        correlationId: correlationId,
        txRepo: this.txRepo,
        now: now,
      });
      return {
        moneyGained,
        povertyBonus,
        currentMoney: settledProfile.moneyBalance,
        treasuryBalance: nextTreasury,
      };
    });
  }
}
