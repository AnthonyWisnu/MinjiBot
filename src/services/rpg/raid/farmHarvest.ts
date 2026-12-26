import { applyIncomePolicyInTx } from "../economy/incomePolicy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertPlayerFree } from "../economy/playerStatus.guard";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { isFlashWeatherActive } from "../../group/groupFlashEvent.cache";
import { clampMoneyCredit } from "../../../utils/currency";
import { toWibDateKey } from "../../../utils/wibDate";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { applyPrestigeMoneyBoost } from "../careerPrestigeCatalog";
import { creditTreasuryInTx } from "../autoWealthTax";
import { COMMODITY_MARKET_TAX_BPS, computeMarketFee } from "../dynamicMarket.engine";
import {
  computeSkillChaBonusPct,
  computeSkillLukBonusPct,
  isBuffActive,
  parseRpgState,
  reserveCappedDailyXp,
  serializeRpgState,
  withFarm,
  type FarmPlotState,
} from "../rpgState";
import { FARM_CROP_MAP } from "./raid.catalog";
import type { CommodityQuote, HarvestFarmResult, SellHarvestResult } from "./raid.types";
import { getCommodityMarketQuotesAt } from "./commodityMarket";
import { applyXpMultipliers } from "./raid.rules";
import { FarmPlanting } from "./farmPlanting";

export abstract class FarmHarvest extends FarmPlanting {
  async harvestFarm(
    groupJid: string,
    userJid: string,
    nowMs: number = Date.now(),
  ): Promise<HarvestFarmResult> {
    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, nowMs, "memanen ladang");

      const remainingPlots: FarmPlotState[] = [];
      const yielded: Record<string, number> = {};
      let harvestedPlots = 0;
      let rawDurationXp = 0;

      const hujanSuburActive = isFlashWeatherActive(groupJid, "hujan_subur", nowMs);
      for (const plot of state.farm.plots) {
        if (plot.readyAt <= nowMs) {
          const spec = FARM_CROP_MAP.get(plot.cropId);
          const rawQty = spec ? this.random.intBetween(spec.minYield, spec.maxYield) : 3;
          const baseQty = hujanSuburActive ? Math.ceil(rawQty * 1.5) : rawQty;
          const extraLuckChance = Math.min(0.65, computeSkillLukBonusPct(state.skills.luk) / 100);
          const bonus = this.random.chance(extraLuckChance) ? 1 : 0;
          const alreadyStored = state.farm.harvest[plot.cropId] ?? 0;
          if (alreadyStored + (yielded[plot.cropId] ?? 0) + baseQty + bonus > 60) {
            remainingPlots.push(plot);
            continue;
          }
          harvestedPlots += 1;
          yielded[plot.cropId] = (yielded[plot.cropId] ?? 0) + baseQty + bonus;
          const plotBaseXp = Math.max(20, Math.round((spec?.growMinutes ?? 60) / 3));
          rawDurationXp += hujanSuburActive ? Math.round(plotBaseXp * 1.35) : plotBaseXp;
        } else {
          remainingPlots.push(plot);
        }
      }

      if (harvestedPlots === 0) {
        throw new AppUserError(
          "Belum ada tanaman yang dapat dipanen. Periksa waktu tumbuh atau jual hasil jika silo penuh (60 per tanaman).",
        );
      }

      const nextHarvest: Record<string, number> = { ...state.farm.harvest };
      for (const [cropId, qty] of Object.entries(yielded)) {
        nextHarvest[cropId] = (nextHarvest[cropId] ?? 0) + qty;
      }

      const multipliedXp = Math.min(
        rawDurationXp * 2,
        applyXpMultipliers(
          rawDurationXp,
          state.skills.int,
          isBuffActive(state, "ramuanxp", nowMs),
          groupJid,
          nowMs,
          state.legacyStars,
        ),
      );
      const farmState = withFarm(state, { plots: remainingPlots, harvest: nextHarvest });
      const xpReservation = reserveCappedDailyXp(
        farmState,
        toWibDateKey(new Date(nowMs)),
        "farmXp",
        multipliedXp,
      );
      const xpGained = xpReservation.xpGranted;
      const nextState = xpReservation.nextState;

      await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          experience: { increment: xpGained },
          rpgState: serializeRpgState(nextState),
        },
      });

      return { harvestedPlots, yielded, xpGained };
    });
  }

  getCommodityMarket(nowMs: number = Date.now()): {
    quotes: CommodityQuote[];
    nextRefreshMs: number;
  } {
    return getCommodityMarketQuotesAt(nowMs);
  }

  async sellAllHarvest(
    groupJid: string,
    userJid: string,
    nowMs: number = Date.now(),
  ): Promise<SellHarvestResult> {
    const { quotes } = getCommodityMarketQuotesAt(nowMs);
    const priceById = new Map<string, bigint>(quotes.map((q) => [q.crop.id, q.price]));
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, nowMs, "menjual hasil panen ladang");
      const entries = Object.entries(state.farm.harvest).filter(([, qty]) => qty > 0);

      if (entries.length === 0) {
        throw new AppUserError(
          "Gudang hasil panen ladangmu kosong! Tanam dulu lewat *.tanam <bibit>* lalu *.panenladang*.",
        );
      }

      let baseTotal = 0n;
      const itemsSold: { cropId: string; label: string; qty: number; subtotal: bigint }[] = [];
      for (const [cropId, qty] of entries) {
        const spec = FARM_CROP_MAP.get(cropId);
        const unitPrice = priceById.get(cropId) ?? spec?.baseMarketPrice ?? 100_000n;
        const subtotal = unitPrice * BigInt(qty);
        baseTotal += subtotal;
        itemsSold.push({
          cropId,
          label: spec?.label ?? cropId,
          qty,
          subtotal,
        });
      }

      const chaBonusPercent = Math.min(35, computeSkillChaBonusPct(state.skills.cha));
      const buffBonusPercent = isBuffActive(state, "jimatcuan", nowMs) ? Math.min(25, 40 - chaBonusPercent) : 0;
      const grossBeforeTax = applyPrestigeMoneyBoost(
        (baseTotal * BigInt(100 + chaBonusPercent + buffBonusPercent)) / 100n,
        state.prestige,
      );
      const marketTaxAmount = computeMarketFee(grossBeforeTax, COMMODITY_MARKET_TAX_BPS);
      const netProceeds = grossBeforeTax > marketTaxAmount ? grossBeforeTax - marketTaxAmount : 0n;
      const totalReceived = clampMoneyCredit(profile.moneyBalance, netProceeds);

      const nextState = withFarm(state, { plots: state.farm.plots, harvest: {} });
      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          moneyBalance: { increment: totalReceived },
          totalMoneyEarned: { increment: totalReceived },
          rpgState: serializeRpgState(nextState),
        },
      });

      await creditTreasuryInTx(tx, groupJid, marketTaxAmount);

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_EARN,
          amount: totalReceived,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `farm_sell_all:tax_${marketTaxAmount.toString()}`,
        },
        tx,
      );

      const settledProfile = await applyIncomePolicyInTx({
        tx, profile: updated, grossIncome: totalReceived, correlationId: correlationId,
        txRepo: this.txRepo, now: new Date(nowMs),
      });
      return {
        itemsSold,
        baseTotal,
        chaBonusPercent,
        buffBonusPercent,
        marketTaxAmount,
        totalReceived,
        currentMoney: settledProfile.moneyBalance,
      };
    });
  }
}
