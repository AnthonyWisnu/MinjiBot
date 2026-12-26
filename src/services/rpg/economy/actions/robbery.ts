import { lockTenantRow } from "../../../../repositories/economyLocks.repository";
import { applyIncomePolicyInTx } from "../incomePolicy.service";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../../errors/appUserError";
import {
  clampMoneyCredit,
  formatRemainingDuration,
  formatRupiah,
  maxBigInt,
  MAX_SAFE_MONEY_BIGINT,
  minBigInt,
  percentOfBigInt,
} from "../../../../utils/currency";
import { normalizeUserJid } from "../../../../utils/jid";
import { generateCorrelationId } from "../../../member/memberEconomy.service";
import { resolveEffectiveLevel } from "../../../member/level.service";
import { lockMemberProfilesInTx } from "../concurrencyLock.helper";
import { assertPlayerFree } from "../playerStatus.guard";
import { assertPvpTargetAllowed, protectPvpTarget } from "../pvpProtection";
import { RPG_COOLDOWNS_MS } from "../../cooldownCatalog";
import {
  getRemainingCooldownMs,
  isInsuranceActive,
  parseRpgState,
  serializeRpgState,
  withJailUntil,
  withUpdatedCooldown,
} from "../../rpgState";
import {
  DEFAULT_GROUP_TREASURY,
  MIN_TARGET_WALLET_FOR_ACTION,
  MAX_ROB_PER_ACTION,
  MAX_ROB_FINE,
} from "./rpgEconomy.constants";
import type { RobResult } from "./rpgEconomy.types";
import { LocalTax } from "./localTax";

export abstract class Robbery extends LocalTax {
  async robMember(
    groupJid: string,
    thiefJid: string,
    victimJid: string,
    now: Date = new Date(),
  ): Promise<RobResult> {
    const normThief = normalizeUserJid(thiefJid);
    const normVictim = normalizeUserJid(victimJid);
    if (!normThief || !normVictim || normThief === normVictim) {
      throw new AppUserError("Masa mau maling dompet sendiri?");
    }

    const cooldownMs = RPG_COOLDOWNS_MS.maling ?? 20 * 60 * 1000;
    const nowMs = now.getTime();
    const success = this.random.chance(0.55);
    const stealPercent = this.random.intBetween(10, 25);
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockTenantRow(tx, groupJid);
      await lockMemberProfilesInTx(tx, groupJid, normThief, normVictim);
      const thief = await this.profileRepo.findOrCreate(groupJid, normThief, tx);
      const victim = await this.profileRepo.findByGroupAndUser(groupJid, normVictim, tx);
      const tenant = await tx.tenantGroup.findUnique({ where: { groupJid } });
      const currentTreasury = tenant?.treasuryBalance ?? DEFAULT_GROUP_TREASURY;
      const thiefState = parseRpgState(thief.rpgState);
      assertPlayerFree(thiefState, nowMs, "melakukan aksi .maling");

      const remaining = getRemainingCooldownMs(thiefState, "maling", cooldownMs, nowMs);
      if (remaining > 0) {
        throw new AppUserError(
          `Sabar, warga lagi waspada! Bisa .maling lagi dalam *${formatRemainingDuration(remaining)}*.`,
        );
      }

      if (!victim || victim.moneyBalance < MIN_TARGET_WALLET_FOR_ACTION) {
        throw new AppUserError(
          `Dompet target hampir kosong (< ${formatRupiah(MIN_TARGET_WALLET_FOR_ACTION)}). Kayaknya uangnya sudah aman di Bank!`,
        );
      }

      const victimState = parseRpgState(victim.rpgState);
      if (isInsuranceActive(victimState, "brankas", nowMs)) {
        throw new AppUserError(
          "Brankas target sedang dilindungi *Asuransi Brankas Anti-Maling*! Aksi maling dibatalkan.",
        );
      }
      assertPvpTargetAllowed(
        resolveEffectiveLevel(thief),
        resolveEffectiveLevel(victim),
        victimState,
        nowMs,
      );
      const protectedState = serializeRpgState(protectPvpTarget(victimState, nowMs));

      if (success) {
        const rawSteal = percentOfBigInt(victim.moneyBalance, stealPercent);
        const stolen = maxBigInt(
          100_000n,
          minBigInt(MAX_ROB_PER_ACTION, rawSteal, victim.moneyBalance),
        );
        const creditToThief = clampMoneyCredit(thief.moneyBalance, stolen);
        const nextThiefState = withUpdatedCooldown(thiefState, "maling", nowMs);

        const debitRes = await tx.groupMemberProfile.updateMany({
          where: { id: victim.id, moneyBalance: { gte: stolen } },
          data: { moneyBalance: { decrement: stolen }, rpgState: protectedState },
        });
        if (debitRes.count === 0) {
          throw new AppUserError("Target keburu menyelamatkan dompetnya ke Bank.");
        }

        const updatedVictim = await tx.groupMemberProfile.findUniqueOrThrow({
          where: { id: victim.id },
        });
        const updatedThief = await tx.groupMemberProfile.update({
          where: { id: thief.id },
          data: {
            moneyBalance: { increment: creditToThief },
            totalMoneyEarned: { increment: creditToThief },
            experience: { increment: 60 },
            rpgState: serializeRpgState(nextThiefState),
          },
        });

        await this.txRepo.create(
          {
            profileId: victim.id,
            groupJid,
            userJid: normVictim,
            actorJid: normThief,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.ROB_DEBIT,
            amount: -stolen,
            balanceBefore: victim.moneyBalance,
            balanceAfter: updatedVictim.moneyBalance,
            correlationId,
          },
          tx,
        );

        await this.txRepo.create(
          {
            profileId: thief.id,
            groupJid,
            userJid: normThief,
            targetUserJid: normVictim,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.ROB_CREDIT,
            amount: creditToThief,
            balanceBefore: thief.moneyBalance,
            balanceAfter: updatedThief.moneyBalance,
            correlationId,
          },
          tx,
        );

        const settledThief = await applyIncomePolicyInTx({
          tx,
          profile: updatedThief,
          grossIncome: creditToThief,
          correlationId: correlationId,
          txRepo: this.txRepo,
          now: now,
        });
        const actualPct =
          victim.moneyBalance > 0n
            ? Math.max(1, Number((stolen * 100n) / victim.moneyBalance))
            : stealPercent;
        const story =
          stolen < rawSteal
            ? `Aksi mulus! Berhasil menyikat ${formatRupiah(stolen)} (~${String(actualPct)}% dompet, kena batas maksimal rampasan) tanpa ketahuan ronda!`
            : `Aksi mulus! Berhasil menyikat ${String(stealPercent)}% isi dompet target tanpa ketahuan ronda!`;
        return {
          success: true,
          story,
          amountMoved: stolen,
          treasuryShare: 0n,
          jailMinutes: 0,
          thiefMoney: settledThief.moneyBalance,
          victimMoney: updatedVictim.moneyBalance,
        };
      }

      // Gagal & ketangkap ronda warga (denda potong dompet, fallback ke ATM agar tak kebal via .atmall)
      const jailMinutes = 15;
      const thiefLiquid = thief.moneyBalance + thief.bankBalance;
      const fine = minBigInt(
        thiefLiquid,
        MAX_ROB_FINE,
        percentOfBigInt(thiefLiquid, 15),
      );
      const walletDebit = minBigInt(thief.moneyBalance, fine);
      const bankDebit = minBigInt(thief.bankBalance, fine - walletDebit);
      const victimCompensation = clampMoneyCredit(victim.moneyBalance, fine / 2n);
      const treasuryShare = fine - victimCompensation;
      const nextThiefState = withJailUntil(
        withUpdatedCooldown(thiefState, "maling", nowMs),
        nowMs + jailMinutes * 60 * 1000,
      );

      const updatedThief = await tx.groupMemberProfile.update({
        where: { id: thief.id },
        data: {
          ...(walletDebit > 0n ? { moneyBalance: { decrement: walletDebit } } : {}),
          ...(bankDebit > 0n ? { bankBalance: { decrement: bankDebit } } : {}),
          rpgState: serializeRpgState(nextThiefState),
        },
      });

      let updatedVictimMoney = victim.moneyBalance;
      const updatedVictim = await tx.groupMemberProfile.update({
          where: { id: victim.id },
          data: {
            moneyBalance: { increment: victimCompensation },
            totalMoneyEarned: { increment: victimCompensation },
            rpgState: protectedState,
          },
        });
      if (victimCompensation > 0n) {
        updatedVictimMoney = updatedVictim.moneyBalance;
      }

      if (tenant && treasuryShare > 0n) {
        await tx.tenantGroup.update({
          where: { groupJid },
          data: { treasuryBalance: minBigInt(MAX_SAFE_MONEY_BIGINT, currentTreasury + treasuryShare) },
        });
      }

      if (walletDebit > 0n) {
        await this.txRepo.create(
          {
            profileId: thief.id,
            groupJid,
            userJid: normThief,
            targetUserJid: normVictim,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.RPG_LOSS,
            amount: -walletDebit,
            balanceBefore: thief.moneyBalance,
            balanceAfter: updatedThief.moneyBalance,
            correlationId,
            note: "rob_caught",
          },
          tx,
        );
      }

      if (bankDebit > 0n) {
        await this.txRepo.create(
          {
            profileId: thief.id,
            groupJid,
            userJid: normThief,
            targetUserJid: normVictim,
            asset: MemberTransactionAsset.BANK,
            type: MemberTransactionType.RPG_LOSS,
            amount: -bankDebit,
            balanceBefore: thief.bankBalance,
            balanceAfter: updatedThief.bankBalance,
            correlationId,
            note: "rob_caught_bank",
          },
          tx,
        );
      }

      if (victimCompensation > 0n) {
        await this.txRepo.create(
          {
            profileId: victim.id,
            groupJid,
            userJid: normVictim,
            actorJid: normThief,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.ROB_CREDIT,
            amount: victimCompensation,
            balanceBefore: victim.moneyBalance,
            balanceAfter: updatedVictim.moneyBalance,
            correlationId,
            note: "rob_caught_victim_compensation",
          },
          tx,
        );
      }

      return {
        success: false,
        story:
          "KETANGKAP RONDA! Sendal ketinggalan di TKP, kamu diamankan hansip grup dan kena denda!",
        amountMoved: fine,
        treasuryShare,
        jailMinutes,
        thiefMoney: updatedThief.moneyBalance,
        victimMoney: updatedVictimMoney,
      };
    });
  }
}
