import { applyIncomePolicyDetailedInTx } from "../economy/incomePolicy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertPlayerFree } from "../economy/playerStatus.guard";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { capXpBoost } from "../../member/economy/xpBoost.policy";
import { clampMoneyCredit } from "../../../utils/currency";
import { toWibDateKey } from "../../../utils/wibDate";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { resolveRank } from "../../member/rank.service";
import { applyDebtCollectorSeizure } from "../economy/pinjol.service";
import { applyPrestigeMoneyBoost, applyPrestigeXpBoost } from "../careerPrestigeCatalog";
import { RANK_SALARY_TABLE } from "../rpgExpansionCatalog";
import { parseRpgState, serializeRpgState, withSalaryDateKey } from "../rpgState";
import type { SalaryClaimResult } from "./expansion.types";
import { PropertyHarvest } from "./propertyHarvest";

export abstract class Salary extends PropertyHarvest {
  async claimSalary(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<SalaryClaimResult> {
    const todayKey = toWibDateKey(now);
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, now.getTime(), "mengambil gaji");
      if (state.lastSalaryDateKey === todayKey) {
        throw new AppUserError(
          "Gaji harianmu hari ini sudah diambil! Kembali lagi besok setelah pukul 00:00 WIB.",
        );
      }

      const rank = resolveRank(profile.experience);
      const spec = RANK_SALARY_TABLE[rank];
      const boostedSalary = applyPrestigeMoneyBoost(spec.money, state.prestige);
      const boostedXp = capXpBoost(spec.xp, applyGroupXpEvent(
        groupJid,
        applyPrestigeXpBoost(spec.xp, state.prestige),
        now.getTime(),
      ), state.legacyStars);
      const seized = applyDebtCollectorSeizure(state, boostedSalary, now.getTime());
      const moneyCredit = clampMoneyCredit(profile.moneyBalance, seized.netIncome);
      const nextState = withSalaryDateKey(seized.nextState, todayKey);

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          moneyBalance: { increment: moneyCredit },
          totalMoneyEarned: { increment: moneyCredit },
          limitBalance: { increment: spec.limit },
          totalLimitsEarned: { increment: spec.limit },
          experience: { increment: boostedXp },
          rpgState: serializeRpgState(nextState),
        },
      });

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.DAILY_REWARD,
          amount: moneyCredit,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `salary:${rank}:${todayKey}`,
        },
        tx,
      );

      const incomeOutcome = await applyIncomePolicyDetailedInTx({
        tx,
        profile: updated,
        grossIncome: moneyCredit,
        correlationId: correlationId,
        txRepo: this.txRepo,
        now: now,
        debtAlreadySettled: true,
      });
      return {
        dateKey: todayKey,
        rank,
        money: moneyCredit,
        autoWealthTaxPaid: incomeOutcome.autoWealthTaxPaid,
        limit: spec.limit,
        xp: boostedXp,
        currentMoney: incomeOutcome.profile.moneyBalance,
        currentLimit: updated.limitBalance,
      };
    });
  }
}
