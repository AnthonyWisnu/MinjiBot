import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../../errors/appUserError";
import { lockTenantRow } from "../../../../repositories/economyLocks.repository";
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
import { resolveEffectiveLevel } from "../../../member/level.service";
import { generateCorrelationId } from "../../../member/memberEconomy.service";
import { RPG_COOLDOWNS_MS } from "../../cooldownCatalog";
import { lockMemberProfilesInTx } from "../concurrencyLock.helper";
import { applyIncomePolicyInTx } from "../incomePolicy.service";
import { assertPlayerFree } from "../playerStatus.guard";
import { assertPvpTargetAllowed, protectPvpTarget } from "../pvpProtection";
import { applyPvpActionFailFineInTx } from "../../interaction/pvpFailFine.helper";
import {
  getRemainingCooldownMs,
  isInsuranceActive,
  parseRpgState,
  serializeRpgState,
  withUpdatedCooldown,
} from "../../rpgState";
import {
  DEFAULT_GROUP_TREASURY,
  MIN_TARGET_WALLET_FOR_ACTION,
  MAX_TAX_PER_ACTION,
} from "./rpgEconomy.constants";
import type { TaxResult } from "./rpgEconomy.types";
import { Corruption } from "./corruption";

export abstract class LocalTax extends Corruption {
  async getGroupTreasury(groupJid: string): Promise<bigint> {
    const tenant = await this.db.tenantGroup.findUnique({ where: { groupJid } });
    return tenant?.treasuryBalance ?? DEFAULT_GROUP_TREASURY;
  }

  async collectTax(
    groupJid: string,
    collectorJid: string,
    targetJid: string,
    now: Date = new Date(),
  ): Promise<TaxResult> {
    const normCollector = normalizeUserJid(collectorJid);
    const normTarget = normalizeUserJid(targetJid);
    if (!normCollector || !normTarget || normCollector === normTarget) {
      throw new AppUserError("Tidak dapat memajaki diri sendiri.");
    }

    const cooldownMs = RPG_COOLDOWNS_MS.pajak ?? 30 * 60 * 1000;
    const nowMs = now.getTime();
    const success = this.random.chance(0.75);
    const taxPercent = this.random.intBetween(6, 12);
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockTenantRow(tx, groupJid);
      await lockMemberProfilesInTx(tx, groupJid, normCollector, normTarget);
      const collector = await this.profileRepo.findOrCreate(groupJid, normCollector, tx);
      const target = await this.profileRepo.findByGroupAndUser(groupJid, normTarget, tx);
      const tenant = await tx.tenantGroup.findUnique({ where: { groupJid } });
      const currentTreasury = tenant?.treasuryBalance ?? DEFAULT_GROUP_TREASURY;
      const collectorState = parseRpgState(collector.rpgState);
      assertPlayerFree(collectorState, nowMs, "menagih pajak");

      const remaining = getRemainingCooldownMs(collectorState, "pajak", cooldownMs, nowMs);
      if (remaining > 0) {
        throw new AppUserError(
          `Petugas pajak sedang rehat. Kamu bisa narik .pajak lagi dalam *${formatRemainingDuration(remaining)}*.`,
        );
      }

      if (!target || target.moneyBalance < MIN_TARGET_WALLET_FOR_ACTION) {
        throw new AppUserError(
          `Target sedang melarat (dompet di bawah ${formatRupiah(MIN_TARGET_WALLET_FOR_ACTION)}). Kasihan, cari sultan lain!`,
        );
      }

      const targetState = parseRpgState(target.rpgState);
      assertPvpTargetAllowed(
        resolveEffectiveLevel(collector),
        resolveEffectiveLevel(target),
        targetState,
        nowMs,
      );

      if (isInsuranceActive(targetState, "brankas", nowMs)) {
        throw new AppUserError(
          "Target sedang dilindungi *Asuransi Brankas Anti-Maling*! Tidak bisa dipajaki sementara.",
        );
      }

      const nextCollectorState = withUpdatedCooldown(collectorState, "pajak", nowMs);
      const nextTargetState = protectPvpTarget(targetState, nowMs);

      if (!success) {
        await tx.groupMemberProfile.update({
          where: { id: target.id },
          data: { rpgState: serializeRpgState(nextTargetState) },
        });
        const { failFine, actorMoneyAfter } = await applyPvpActionFailFineInTx({
          tx,
          txRepo: this.txRepo,
          actor: collector,
          nextState: nextCollectorState,
          groupJid,
          actorJid: normCollector,
          targetJid: normTarget,
          correlationId,
          note: "tax_fail_fine",
          errorMessage: "Transaksi bentrok dengan aksi lain, silakan ulangi sebentar lagi.",
        });
        const nextTreasuryFail = minBigInt(MAX_SAFE_MONEY_BIGINT, currentTreasury + failFine);
        if (failFine > 0n && tenant) {
          await tx.tenantGroup.update({
            where: { groupJid },
            data: { treasuryBalance: nextTreasuryFail },
          });
        }
        return {
          success: false,
          story:
            "Target pura-pura lupa password dompet dan kabur ke luar negeri! Penagihan pajak gagal.",
          taxCollected: 0n,
          collectorShare: 0n,
          treasuryShare: 0n,
          failFinePaid: failFine,
          collectorMoney: actorMoneyAfter,
          targetMoney: target.moneyBalance,
          treasuryBalance: nextTreasuryFail,
        };
      }

      const rawTax = percentOfBigInt(target.moneyBalance, taxPercent);
      const taxCollected = maxBigInt(
        100_000n,
        minBigInt(MAX_TAX_PER_ACTION, rawTax, target.moneyBalance),
      );
      const collectorShare = clampMoneyCredit(
        collector.moneyBalance,
        percentOfBigInt(taxCollected, 40),
      );
      const treasuryShare = taxCollected - collectorShare;
      const nextTreasury = minBigInt(MAX_SAFE_MONEY_BIGINT, currentTreasury + treasuryShare);

      const debitRes = await tx.groupMemberProfile.updateMany({
        where: { id: target.id, moneyBalance: { gte: taxCollected } },
        data: {
          moneyBalance: { decrement: taxCollected },
          rpgState: serializeRpgState(nextTargetState),
        },
      });
      if (debitRes.count === 0) {
        throw new AppUserError("Dompet target keburu kosong saat dipajaki.");
      }

      const updatedTarget = await tx.groupMemberProfile.findUniqueOrThrow({
        where: { id: target.id },
      });
      const updatedCollector = await tx.groupMemberProfile.update({
        where: { id: collector.id },
        data: {
          moneyBalance: { increment: collectorShare },
          totalMoneyEarned: { increment: collectorShare },
          experience: { increment: 45 },
          rpgState: serializeRpgState(nextCollectorState),
        },
      });

      if (tenant) {
        await tx.tenantGroup.update({
          where: { groupJid },
          data: { treasuryBalance: nextTreasury },
        });
      }

      await this.txRepo.create(
        {
          profileId: target.id,
          groupJid,
          userJid: normTarget,
          actorJid: normCollector,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.TAX_DEBIT,
          amount: -taxCollected,
          balanceBefore: target.moneyBalance,
          balanceAfter: updatedTarget.moneyBalance,
          correlationId,
        },
        tx,
      );

      await this.txRepo.create(
        {
          profileId: collector.id,
          groupJid,
          userJid: normCollector,
          targetUserJid: normTarget,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.TAX_CREDIT,
          amount: collectorShare,
          balanceBefore: collector.moneyBalance,
          balanceAfter: updatedCollector.moneyBalance,
          correlationId,
        },
        tx,
      );

      const settledCollector = await applyIncomePolicyInTx({
        tx,
        profile: updatedCollector,
        grossIncome: collectorShare,
        correlationId,
        txRepo: this.txRepo,
        now,
      });
      const latestTreasury = await tx.tenantGroup.findUnique({ where: { groupJid } });
      return {
        success: true,
        story: `Berhasil menarik pajak kekayaan ${String(taxPercent)}% dari dompet target!`,
        taxCollected,
        collectorShare,
        treasuryShare,
        collectorMoney: settledCollector.moneyBalance,
        targetMoney: updatedTarget.moneyBalance,
        treasuryBalance: latestTreasury?.treasuryBalance ?? nextTreasury,
      };
    });
  }
}
