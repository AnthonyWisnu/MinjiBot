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
  getStartupDividendPayout,
  STARTUP_DIVIDEND_COOLDOWN_MS,
  STARTUP_MIN_PLAYER_LEVEL,
} from "../careerPrestigeCatalog";
import { applyDailyAutoWealthTaxInTx, settlePendingWealthTaxFromInflowInTx } from "../autoWealthTax";
import { parseRpgState, serializeRpgState, withStartup, withUpdatedCooldown } from "../rpgState";
import type { StartupDividendResult } from "./career.types";
import { applyDebtCollectorSeizure } from "../economy/pinjol.service";
import { Startup } from "./startup";

export abstract class StartupDividend extends Startup {
  async claimDividend(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<StartupDividendResult> {
    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      if (!state.startup) {
        throw new AppUserError("Kamu belum punya startup. Buat dulu lewat .buatstartup <nama>.");
      }
      const playerLevel = resolveEffectiveLevel(profile);
      if (playerLevel < STARTUP_MIN_PLAYER_LEVEL) {
        throw new AppUserError(
          `Menarik dividen startup membutuhkan minimal *Level ${String(STARTUP_MIN_PLAYER_LEVEL)}* (levelmu saat ini Lv.${String(playerLevel)}). Naikkan lewat *.levelup* dulu!`,
        );
      }

      const elapsed = Math.max(0, nowMs - state.startup.lastDividendAt);
      if (state.startup.lastDividendAt > 0 && elapsed < STARTUP_DIVIDEND_COOLDOWN_MS) {
        const waitMs = STARTUP_DIVIDEND_COOLDOWN_MS - elapsed;
        throw new AppUserError(
          `Dividen *${state.startup.name}* baru bisa ditarik lagi dalam ${formatRemainingDuration(waitMs)}.`,
        );
      }

      const basePayout = getStartupDividendPayout(state.startup.level, state.startup.employees);
      const grossPayout = applyPrestigeMoneyBoost(basePayout, state.prestige);
      const baseXp = 80 + state.startup.level * 20;
      const xpEarned = capXpBoost(baseXp, applyGroupXpEvent(
        groupJid,
        applyPrestigeXpBoost(baseXp, state.prestige),
        nowMs,
      ), state.legacyStars);
      const seized = applyDebtCollectorSeizure(state, grossPayout, nowMs);
      let nextState = withStartup(seized.nextState, { ...state.startup, lastDividendAt: nowMs });
      nextState = withUpdatedCooldown(nextState, "startup_dividend", nowMs);

      const pendingSettle = await settlePendingWealthTaxFromInflowInTx({
        tx,
        profileId: profile.id,
        groupJid,
        userJid,
        grossInflow: seized.netIncome,
        walletBefore: profile.moneyBalance,
        state: nextState,
        correlationId,
        txRepo: this.txRepo,
      });
      nextState = pendingSettle.nextState;
      const credit = clampMoneyCredit(profile.moneyBalance, pendingSettle.netInflow);

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          moneyBalance: { increment: credit },
          totalMoneyEarned: { increment: credit },
          experience: { increment: xpEarned },
          rpgState: serializeRpgState(nextState),
        },
      });

      if (credit > 0n) {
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
            note: `startup_dividend:${state.startup.name}`,
          },
          tx,
        );
      }

      const wealthTax = await applyDailyAutoWealthTaxInTx({
        tx,
        profileId: profile.id,
        groupJid,
        userJid,
        currentWallet: updated.moneyBalance,
        currentBank: updated.bankBalance,
        state: nextState,
        todayKey: toWibDateKey(now),
        correlationId,
        txRepo: this.txRepo,
        now,
      });

      return {
        startupName: state.startup.name,
        level: state.startup.level,
        employees: state.startup.employees,
        dividendGross: credit,
        xpEarned,
        debtSeized: seized.debtSeized,
        remainingDebt: seized.remainingDebt,
        currentMoney: wealthTax.walletAfter,
      };
    });
  }
}
