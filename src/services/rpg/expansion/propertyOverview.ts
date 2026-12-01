import type { GroupMemberProfile } from "@prisma/client";
import { clampMoneyCredit, formatRemainingDuration } from "../../../utils/currency";
import { AppUserError } from "../../../errors/appUserError";
import { applyDebtCollectorSeizure } from "../economy/pinjol.service";
import { PROPERTY_CATALOG, PROPERTY_MIN_HARVEST_MS } from "../rpgExpansionCatalog";
import { creditTreasuryInTx, settlePendingWealthTaxFromInflowInTx } from "../autoWealthTax";
import { parseRpgState, type MemberRpgState } from "../rpgState";
import type { PropertyOverviewItem, PropertyOverview } from "./expansion.types";
import type { ExpansionTx } from "./expansion.ports";
import { computePendingPropertyIncome } from "./propertyIncome";
import { DailyQuests } from "./dailyQuests";

export abstract class PropertyOverviewService extends DailyQuests {
  async getPropertiesOverview(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<PropertyOverview> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);
    const pending = computePendingPropertyIncome(state, now.getTime());

    const items: PropertyOverviewItem[] = PROPERTY_CATALOG.map((spec) => {
      const owned = state.properties[spec.id] ?? 0;
      return {
        spec,
        owned,
        hourlyIncome: spec.incomePerHour * BigInt(owned),
      };
    });

    return {
      items,
      totalOwned: pending.totalOwned,
      totalHourlyIncome: pending.hourlyIncome,
      pendingHarvest: pending.pendingMoney,
      elapsedMs: pending.elapsedMs,
      moneyBalance: profile.moneyBalance,
    };
  }

  protected async settlePendingPropertyOnTradeInTx(input: {
    tx: ExpansionTx;
    profile: GroupMemberProfile;
    state: MemberRpgState;
    groupJid: string;
    userJid: string;
    correlationId: string;
    nowMs: number;
    enforceHarvestLockout?: boolean;
  }): Promise<{ autoHarvested: bigint; operationalTax: bigint; nextState: MemberRpgState }> {
    const pending = computePendingPropertyIncome(input.state, input.nowMs);
    if (
      input.enforceHarvestLockout !== false &&
      pending.totalOwned > 0 &&
      input.state.lastPropertyHarvestAt > 0 &&
      pending.elapsedMs < PROPERTY_MIN_HARVEST_MS
    ) {
      throw new AppUserError(`Perdagangan properti tersedia setelah masa panen selesai. Tunggu ${formatRemainingDuration(PROPERTY_MIN_HARVEST_MS - pending.elapsedMs)}.`);
    }
    if (pending.totalOwned <= 0 || pending.pendingMoney <= 0n) {
      return { autoHarvested: 0n, operationalTax: 0n, nextState: input.state };
    }

    const operationalTax = pending.operationalTax;
    const netAfterTax =
      pending.pendingMoney > operationalTax ? pending.pendingMoney - operationalTax : 0n;
    const seized = applyDebtCollectorSeizure(input.state, netAfterTax, input.nowMs);
    const pendingSettle = await settlePendingWealthTaxFromInflowInTx({
      tx: input.tx,
      profileId: input.profile.id,
      groupJid: input.groupJid,
      userJid: input.userJid,
      grossInflow: seized.netIncome,
      walletBefore: input.profile.moneyBalance,
      state: seized.nextState,
      correlationId: input.correlationId,
      txRepo: this.txRepo,
    });
    const autoHarvested = clampMoneyCredit(input.profile.moneyBalance, pendingSettle.netInflow);
    if (operationalTax > 0n) {
      await creditTreasuryInTx(input.tx, input.groupJid, operationalTax);
    }

    return {
      autoHarvested,
      operationalTax,
      nextState: pendingSettle.nextState,
    };
  }
}
