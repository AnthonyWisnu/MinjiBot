import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { formatRupiah } from "../../../utils/currency";
import { toWibDateKey } from "../../../utils/wibDate";
import { resolveEffectiveLevel } from "../../member/level.service";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertPlayerFree } from "../economy/playerStatus.guard";
import {
  isBuffActive,
  MAX_FARM_PLOTS,
  parseRpgState,
  reserveCappedDailyXp,
  serializeRpgState,
  withFarm,
  type FarmPlotState,
} from "../rpgState";
import { FARM_WATER_SPEEDUP_PERCENT } from "./raid.constants";
import { FARM_CROP_CATALOG, FARM_CROP_MAP } from "./raid.catalog";
import type { FarmOverviewResult, PlantCropResult, WaterFarmResult } from "./raid.types";
import { getCommodityMarketQuotesAt } from "./commodityMarket";
import { applyXpMultipliers } from "./raid.rules";
import { RaidSkills } from "./raidSkills";

export abstract class FarmPlanting extends RaidSkills {
  // ======================== 3. LADANG & PASAR KOMODITAS ========================

  async getFarmOverview(
    groupJid: string,
    userJid: string,
    nowMs: number = Date.now(),
  ): Promise<FarmOverviewResult> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);
    const { quotes } = getCommodityMarketQuotesAt(nowMs);
    const priceById = new Map<string, bigint>(quotes.map((q) => [q.crop.id, q.price]));

    const plots = state.farm.plots.map((p) => {
      const spec = FARM_CROP_MAP.get(p.cropId);
      const remainingMs = Math.max(0, p.readyAt - nowMs);
      return {
        cropId: p.cropId,
        label: spec?.label ?? p.cropId,
        watered: p.watered,
        ready: remainingMs === 0,
        remainingMs,
      };
    });

    let estimatedSellTotal = 0n;
    const harvest = Object.entries(state.farm.harvest)
      .filter(([, qty]) => qty > 0)
      .map(([cropId, qty]) => {
        const spec = FARM_CROP_MAP.get(cropId);
        const unitPrice = priceById.get(cropId) ?? spec?.baseMarketPrice ?? 100_000n;
        const subtotal = unitPrice * BigInt(qty);
        estimatedSellTotal += subtotal;
        return {
          cropId,
          label: spec?.label ?? cropId,
          qty,
          unitPrice,
          subtotal,
        };
      });

    return {
      maxPlots: MAX_FARM_PLOTS,
      plots,
      harvest,
      estimatedSellTotal,
    };
  }

  async plantCrop(
    groupJid: string,
    userJid: string,
    rawCropId: string,
    quantity = 1,
    nowMs: number = Date.now(),
  ): Promise<PlantCropResult> {
    const crop = FARM_CROP_MAP.get(rawCropId.trim().toLowerCase());
    if (!crop) {
      const ids = FARM_CROP_CATALOG.map((c) => c.id).join(", ");
      throw new AppUserError(`Bibit "${rawCropId}" tidak dikenal. Bibit tersedia: ${ids}.`);
    }
    if (!Number.isInteger(quantity) || quantity <= 0 || quantity > MAX_FARM_PLOTS) {
      throw new AppUserError(`Jumlah petak tanam harus antara 1 sampai ${String(MAX_FARM_PLOTS)}.`);
    }

    const totalCost = crop.seedPrice * BigInt(quantity);
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const playerLevel = resolveEffectiveLevel(profile);
      if (playerLevel < crop.minLevel) {
        throw new AppUserError(
          `Menanam *${crop.label}* membutuhkan minimal *Level ${String(crop.minLevel)}* (levelmu saat ini Lv.${String(playerLevel)}). Naikkan lewat *.levelup*!`,
        );
      }
      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, nowMs, "menanam di ladang");
      const freeSlots = MAX_FARM_PLOTS - state.farm.plots.length;

      if (freeSlots < quantity) {
        throw new AppUserError(
          `Petak ladang kosong hanya *${String(freeSlots)}* dari ${String(MAX_FARM_PLOTS)}. Panen dulu lewat *.panenladang*!`,
        );
      }
      if (profile.moneyBalance < totalCost) {
        throw new AppUserError(
          `Uang dompet kurang! Biaya ${String(quantity)}x bibit ${crop.label} = *${formatRupiah(totalCost)}*, dompetmu ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const growMs = crop.growMinutes * 60 * 1000;
      const newPlots: FarmPlotState[] = [...state.farm.plots];
      for (let i = 0; i < quantity; i += 1) {
        newPlots.push({
          cropId: crop.id,
          plantedAt: nowMs,
          readyAt: nowMs + growMs,
          watered: false,
        });
      }

      const nextState = withFarm(state, { plots: newPlots, harvest: state.farm.harvest });
      const res = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: totalCost } },
        data: {
          moneyBalance: { decrement: totalCost },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (res.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup untuk membeli bibit.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -totalCost,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `farm_plant_${crop.id}`,
        },
        tx,
      );

      return {
        crop,
        plantedCount: quantity,
        totalCost,
        currentMoney: updated.moneyBalance,
        usedPlots: nextState.farm.plots.length,
        maxPlots: MAX_FARM_PLOTS,
      };
    });
  }

  async waterFarm(
    groupJid: string,
    userJid: string,
    nowMs: number = Date.now(),
  ): Promise<WaterFarmResult> {
    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, nowMs, "menyiram ladang");

      let wateredCount = 0;
      const nextPlots = state.farm.plots.map((p) => {
        if (!p.watered && p.readyAt > nowMs) {
          wateredCount += 1;
          const remaining = p.readyAt - nowMs;
          const reduced = Math.floor((remaining * (100 - FARM_WATER_SPEEDUP_PERCENT)) / 100);
          return { ...p, watered: true, readyAt: nowMs + reduced };
        }
        return p;
      });

      if (wateredCount === 0) {
        throw new AppUserError(
          "Tidak ada tanaman yang perlu disiram (semua sudah disiram, sudah siap panen, atau ladang kosong).",
        );
      }

      const rawWaterXp = applyXpMultipliers(
        10 * wateredCount,
        state.skills.int,
        isBuffActive(state, "ramuanxp", nowMs),
        groupJid,
        nowMs,
        state.legacyStars,
      );
      const farmState = withFarm(state, { plots: nextPlots, harvest: state.farm.harvest });
      const xpReservation = reserveCappedDailyXp(
        farmState,
        toWibDateKey(new Date(nowMs)),
        "farmXp",
        rawWaterXp,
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

      return { wateredCount, xpGained };
    });
  }
}
