import { applyIncomePolicyInTx } from "../../rpg/economy/incomePolicy.service";
import { lockMemberProfilesInTx } from "../../rpg/economy/concurrencyLock.helper";
import { assertPlayerFree } from "../../rpg/economy/playerStatus.guard";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { clampMoneyCredit, formatRupiah } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { uiBoldField, uiField, uiHeader } from "../../../utils/mobileUi";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { resolveEffectiveLevel } from "../../member/level.service";
import { parseRpgState, serializeRpgState, withCrateDelta, withUpdatedCooldown } from "../../rpg/rpgState";
import { getJakartaDayInt } from "./casinoRules";
import { RussianRoulette } from "./russianRoulette";
import { reserveCasinoXp } from "./casinoXp.policy";

export abstract class DailySpin extends RussianRoulette {
  async playDailySpin(groupJid: string, userJid: string, nowMs = Date.now()): Promise<string> {
    const normUser = normalizeUserJid(userJid);
    const todayInt = getJakartaDayInt(nowMs);
    const roll = this.random.intBetween(1, 100);
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, normUser);
      const prof = await this.profileRepo.findOrCreate(groupJid, normUser, tx);
      const effectiveLevel = resolveEffectiveLevel(prof);
      if (effectiveLevel < 5) {
        throw new AppUserError(
          `Roda Keberuntungan (.spin) terbuka mulai *Lv.5*.\nProgres saat ini: Lv.${String(effectiveLevel)}/5. Kumpulkan XP dari .mulung atau game.`,
        );
      }
      const state = parseRpgState(prof.rpgState);
      assertPlayerFree(state, nowMs, "memutar Roda Keberuntungan");
      if ((state.cooldowns.spin_day ?? 0) === todayInt) {
        throw new AppUserError("Kamu sudah memutar Roda Keberuntungan (.spin) hari ini! Kembali lagi besok pukul 00:00 WIB.");
      }

      let nextState = withUpdatedCooldown(state, "spin_day", todayInt);
      let moneyPrize = 0n;
      let limitPrize = 0;
      let pointsPrize = 0;
      let label = "";

      if (roll <= 8) {
        moneyPrize = 75_000n;
        label = `JACKPOT SULTAN ${formatRupiah(moneyPrize)}!`;
      } else if (roll <= 18) {
        nextState = withCrateDelta(nextState, "common", 1);
        label = "+1 Peti Gacha COMMON (.open common)!";
      } else if (roll <= 22) {
        nextState = withCrateDelta(nextState, "uncommon", 1);
        label = "+1 Peti Gacha UNCOMMON (.open uncommon)!";
      } else if (roll <= 34) {
        limitPrize = 2;
        label = "+2 Limit Gratis!";
      } else if (roll <= 55) {
        moneyPrize = 45_000n;
        label = `Uang Tunai ${formatRupiah(moneyPrize)}!`;
      } else if (roll <= 75) {
        pointsPrize = 10;
        label = "+10 Poin Game!";
      } else if (roll <= 92) {
        moneyPrize = 25_000n;
        label = `Uang Tunai ${formatRupiah(moneyPrize)}!`;
      } else {
        moneyPrize = 15_000n;
        label = `Hiburan ${formatRupiah(moneyPrize)} (nyaris zonk!)`;
      }

      const casinoXp = reserveCasinoXp(nextState, applyGroupXpEvent(groupJid, 60, nowMs), nowMs);
      const spinXp = casinoXp.xp;
      nextState = casinoXp.nextState;
      const credit = moneyPrize > 0n ? clampMoneyCredit(prof.moneyBalance, moneyPrize) : 0n;
      const updated = await tx.groupMemberProfile.update({
        where: { id: prof.id },
        data: {
          ...(credit > 0n
            ? { moneyBalance: { increment: credit }, totalMoneyEarned: { increment: credit } }
            : {}),
          ...(limitPrize > 0
            ? { limitBalance: { increment: limitPrize }, totalLimitsEarned: { increment: limitPrize } }
            : {}),
          ...(pointsPrize > 0
            ? { pointsBalance: { increment: pointsPrize }, totalPointsEarned: { increment: pointsPrize } }
            : {}),
          experience: { increment: spinXp },
          rpgState: serializeRpgState(nextState),
        },
      });

      if (credit > 0n) {
        await this.txRepo.create(
          {
            profileId: prof.id,
            groupJid,
            userJid: normUser,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.DAILY_REWARD,
            amount: credit,
            balanceBefore: prof.moneyBalance,
            balanceAfter: updated.moneyBalance,
            correlationId,
            note: "daily_spin_money",
          },
          tx,
        );
      }
      if (limitPrize > 0) {
        await this.txRepo.create(
          {
            profileId: prof.id,
            groupJid,
            userJid: normUser,
            asset: MemberTransactionAsset.LIMIT,
            type: MemberTransactionType.DAILY_REWARD,
            amount: limitPrize,
            balanceBefore: prof.limitBalance,
            balanceAfter: updated.limitBalance,
            correlationId,
            note: "daily_spin_limit",
          },
          tx,
        );
      }
      if (pointsPrize > 0) {
        await this.txRepo.create(
          {
            profileId: prof.id,
            groupJid,
            userJid: normUser,
            asset: MemberTransactionAsset.POINT,
            type: MemberTransactionType.DAILY_REWARD,
            amount: pointsPrize,
            balanceBefore: prof.pointsBalance,
            balanceAfter: updated.pointsBalance,
            correlationId,
            note: "daily_spin_points",
          },
          tx,
        );
      }

      const settledProfile = await applyIncomePolicyInTx({
        tx, profile: updated, grossIncome: credit, correlationId: correlationId,
        txRepo: this.txRepo, now: new Date(nowMs),
      });
      return [
        uiHeader("RODA KEBERUNTUNGAN"),
        uiBoldField("Hadiah", label),
        uiField("Bonus", `+${String(spinXp)} XP`),
        uiBoldField("Dompet", formatRupiah(settledProfile.moneyBalance)),
        uiField("Limit", `${String(updated.limitBalance)} Limit`),
      ].join("\n");
    });
  }

  protected sweep(nowMs: number): void {
    // Blackjack AFK timeout hangus penuh (forfeit) untuk menutup celah kabur saat kartu jelek
    for (const [k, s] of this.bjSessions.entries()) {
      if (s.expiresAt <= nowMs) {
        this.bjSessions.delete(k);
      }
    }
    for (const [k, s] of this.hilowSessions.entries()) {
      if (s.expiresAt <= nowMs) {
        this.hilowSessions.delete(k);
        this.enqueueEscrowRefund(s.groupJid, s.userJid, s.bet / 2n, "hilow_timeout_refund");
      }
    }
    for (const [k, s] of this.suitChallenges.entries()) {
      if (s.expiresAt <= nowMs) {
        this.suitChallenges.delete(k);
        if (s.challengerEscrowed) {
          this.enqueueEscrowRefund(s.groupJid, s.challengerJid, s.bet, "suit_pvp_timeout_refund");
        }
        if (s.opponentEscrowed) {
          this.enqueueEscrowRefund(s.groupJid, s.opponentJid, s.bet, "suit_pvp_timeout_refund");
        }
      }
    }
  }
}
