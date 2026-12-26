import { lockTenantRow } from "../../../../repositories/economyLocks.repository";
import { applyIncomePolicyInTx } from "../incomePolicy.service";
import { lockMemberProfilesInTx } from "../concurrencyLock.helper";
import { assertPlayerFree } from "../playerStatus.guard";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../../errors/appUserError";
import {
  absBigInt,
  clampMoneyCredit,
  formatRemainingDuration,
  formatRupiah,
  MAX_SAFE_MONEY_BIGINT,
  minBigInt,
} from "../../../../utils/currency";
import { applyGroupXpEvent } from "../../../group/groupXpEvent.cache";
import { generateCorrelationId } from "../../../member/memberEconomy.service";
import { resolveEffectiveLevel } from "../../../member/level.service";
import { RPG_COOLDOWNS_MS } from "../../cooldownCatalog";
import { getRemainingCooldownMs, parseRpgState, serializeRpgState, withUpdatedCooldown } from "../../rpgState";
import { CASINO_MIN_BET, CASINO_MAX_BET } from "./rpgEconomy.constants";
import type { CasinoResult } from "./rpgEconomy.types";
import { Bansos } from "./bansos";
import { reserveCasinoXp } from "../../../game/casino/casinoXp.policy";
import { CASINO_TABLE_COOLDOWN_MS, getCasinoBetCap } from "../../../game/casino/casinoBet.policy";

export abstract class RpgCasino extends Bansos {
  async playCasino(
    groupJid: string,
    userJid: string,
    betInput: bigint | "all",
    now: Date = new Date(),
  ): Promise<CasinoResult> {
    const cooldownMs = RPG_COOLDOWNS_MS.casino ?? 10_000;
    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    const p1 = this.random.intBetween(1, 6);
    const p2 = this.random.intBetween(1, 6);
    const d1 = this.random.intBetween(1, 6);
    const d2 = this.random.intBetween(1, 6);
    const pTotal = p1 + p2;
    const dTotal = d1 + d2;

    return this.db.$transaction(async (tx) => {
      await lockTenantRow(tx, groupJid);
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const tenant = await tx.tenantGroup.findUnique({ where: { groupJid } });
      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, nowMs, "bermain casino");

      const remaining = Math.max(getRemainingCooldownMs(state, "casino", cooldownMs, nowMs),
        getRemainingCooldownMs(state, "casino_table", CASINO_TABLE_COOLDOWN_MS, nowMs));
      if (remaining > 0) {
        throw new AppUserError(
          `Tunggu *${formatRemainingDuration(remaining)}* sebelum taruhan casino berikutnya.`,
        );
      }

      const cap = minBigInt(CASINO_MAX_BET, getCasinoBetCap(resolveEffectiveLevel(profile)));
      const betAmount = betInput === "all" ? minBigInt(profile.moneyBalance, cap) : betInput;

      if (betAmount < CASINO_MIN_BET || betAmount > cap) {
        throw new AppUserError(
          `Taruhan casino antara ${formatRupiah(CASINO_MIN_BET)} sampai ${formatRupiah(cap)}.`,
        );
      }

      if (profile.moneyBalance < betAmount) {
        throw new AppUserError(
          `Uang di dompet tidak cukup! Dompet kamu: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const cooldownState = withUpdatedCooldown(withUpdatedCooldown(state, "casino", nowMs), "casino_table", nowMs);
      let outcome: CasinoResult["outcome"];
      let netDelta = 0n;
      let xpGained = 10;

      if (pTotal > dTotal) {
        const isJackpot = p1 === 6 && p2 === 6;
        outcome = isJackpot ? "jackpot" : "win";
        const profit = isJackpot ? (betAmount * 3n) / 2n : betAmount * 1709n / 1800n;
        netDelta = clampMoneyCredit(profile.moneyBalance, profit);
        xpGained = isJackpot ? 75 : 35;
      } else if (pTotal === dTotal && dTotal < 8) {
        outcome = "draw";
        netDelta = 0n;
        xpGained = 10;
      } else {
        outcome = "lose";
        netDelta = -betAmount;
        xpGained = 10;
      }

      const casinoXp = reserveCasinoXp(cooldownState, applyGroupXpEvent(groupJid, xpGained, nowMs), nowMs);
      const xpGainedFinal = casinoXp.xp;
      const updateData: Record<string, unknown> = {
        experience: { increment: xpGainedFinal },
        rpgState: serializeRpgState(casinoXp.nextState),
      };
      if (netDelta > 0n) {
        updateData.moneyBalance = { increment: netDelta };
        updateData.totalMoneyEarned = { increment: netDelta };
      } else if (netDelta < 0n) {
        updateData.moneyBalance = { decrement: absBigInt(netDelta) };
      }

      const debitCheck = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: betAmount } },
        data: updateData,
      });
      if (debitCheck.count === 0) {
        throw new AppUserError("Transaksi bentrok dengan aksi lain, silakan ulangi sebentar lagi.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({
        where: { id: profile.id },
      });

      if (netDelta < 0n && tenant) {
        const houseTax = absBigInt(netDelta) / 2n;
        await tx.tenantGroup.update({
          where: { groupJid },
          data: {
            treasuryBalance: minBigInt(MAX_SAFE_MONEY_BIGINT, tenant.treasuryBalance + houseTax),
          },
        });
      }

      if (netDelta !== 0n) {
        await this.txRepo.create(
          {
            profileId: profile.id,
            groupJid,
            userJid,
            asset: MemberTransactionAsset.MONEY,
            type: netDelta > 0n ? MemberTransactionType.RPG_EARN : MemberTransactionType.RPG_LOSS,
            amount: netDelta,
            balanceBefore: profile.moneyBalance,
            balanceAfter: updated.moneyBalance,
            correlationId,
            note: `casino_${outcome}`,
          },
          tx,
        );
      }

      const settledProfile = await applyIncomePolicyInTx({
        tx, profile: updated, grossIncome: netDelta, correlationId,
        txRepo: this.txRepo, now: now,
      });
      return {
        outcome,
        betAmount,
        netDelta,
        playerDice: [p1, p2],
        dealerDice: [d1, d2],
        xpGained: xpGainedFinal,
        currentMoney: settledProfile.moneyBalance,
      };
    });
  }
}
