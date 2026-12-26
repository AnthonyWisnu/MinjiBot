import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertPlayerFree } from "../economy/playerStatus.guard";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { clampMoneyCredit, formatRemainingDuration } from "../../../utils/currency";
import { toWibDateKey } from "../../../utils/wibDate";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { applyDebtCollectorSeizure } from "../economy/pinjol.service";
import { PROPERTY_MIN_HARVEST_MS } from "../rpgExpansionCatalog";
import { applyDailyAutoWealthTaxInTx, creditTreasuryInTx, settlePendingWealthTaxFromInflowInTx } from "../autoWealthTax";
import { parseRpgState, serializeRpgState, withPropertyHarvestAt, withUpdatedCooldown } from "../rpgState";
import type { PropertyHarvestResult } from "./expansion.types";
import { computePendingPropertyIncome } from "./propertyIncome";
import { PropertyTrade } from "./propertyTrade";

export abstract class PropertyHarvest extends PropertyTrade {
  async harvestProperties(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<PropertyHarvestResult> {
    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, nowMs, "memanen hasil properti");
      const pending = computePendingPropertyIncome(state, nowMs);

      if (pending.totalOwned === 0) {
        throw new AppUserError(
          "Kamu belum memiliki properti. Lihat daftar properti di .properti dan beli dengan .beliproperti <nama>.",
        );
      }

      if (pending.elapsedMs < PROPERTY_MIN_HARVEST_MS || pending.pendingMoney <= 0n) {
        const waitMs = Math.max(1_000, PROPERTY_MIN_HARVEST_MS - pending.elapsedMs);
        throw new AppUserError(
          `Hasil sewa properti belum siap dipanen. Tunggu ${formatRemainingDuration(waitMs)} lagi ya.`,
        );
      }

      const grossMoney = pending.pendingMoney;
      const operationalTax = pending.operationalTax;
      const netMoney = grossMoney > operationalTax ? grossMoney - operationalTax : 0n;
      const seized = applyDebtCollectorSeizure(state, netMoney, nowMs);
      let nextState = withPropertyHarvestAt(seized.nextState, nowMs);
      nextState = withUpdatedCooldown(nextState, "panen", nowMs);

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
          rpgState: serializeRpgState(nextState),
        },
      });

      if (operationalTax > 0n) {
        await creditTreasuryInTx(tx, groupJid, operationalTax);
      }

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
          note: `harvest_properties:${String(pending.totalOwned)}:tax_${String(operationalTax)}`,
        },
        tx,
      );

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
        grossMoney,
        operationalTax,
        harvestedMoney: credit,
        autoWealthTaxPaid: wealthTax.taxPaid + pendingSettle.settledTax,
        elapsedMs: pending.elapsedMs,
        totalOwned: pending.totalOwned,
        currentMoney: wealthTax.walletAfter,
      };
    });
  }
}
