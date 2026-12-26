import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { isFlashWeatherActive } from "../../group/groupFlashEvent.cache";
import { formatRupiah } from "../../../utils/currency";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertPlayerFree } from "../economy/playerStatus.guard";
import {
  BUFF_KEYS,
  parseRpgState,
  serializeRpgState,
  withBuffUntil,
  withItemDelta,
  withItemsDelta,
  type BuffKey,
} from "../rpgState";
import { BUFF_DURATION_MS, BUFF_MAX_STACK_MS } from "./raid.constants";
import { BLACK_MARKET_CATALOG, BLACK_MARKET_MAP, type BlackMarketBuffSpec } from "./raid.catalog";
import type {
  BlackMarketOverviewResult,
  BatchBuffRequest,
  BuyBuffResult,
  BuyBuffBatchResult,
  UseBuffResult,
  UseBuffBatchResult,
} from "./raid.types";
import { FarmHarvest } from "./farmHarvest";

export abstract class BlackMarket extends FarmHarvest {
  // ======================== 4. BLACK MARKET BUFFS ========================

  async getBlackMarketOverview(
    groupJid: string,
    userJid: string,
    nowMs: number = Date.now(),
  ): Promise<BlackMarketOverviewResult> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);
    const discountActive = isFlashWeatherActive(groupJid, "diskon_bm", nowMs);
    const items = BLACK_MARKET_CATALOG.map((spec) => ({
      spec: discountActive ? { ...spec, price: (spec.price * 75n) / 100n } : spec,
      ownedQty: state.items[spec.itemKey] ?? 0,
      activeRemainingMs: Math.max(0, state.buffs[spec.id] - nowMs),
    }));
    return { items, currentMoney: profile.moneyBalance };
  }

  async buyBlackMarketBuff(
    groupJid: string,
    userJid: string,
    rawBuffId: string,
    quantity = 1,
  ): Promise<BuyBuffResult> {
    const res = await this.buyBlackMarketBuffBatch(groupJid, userJid, [
      { buffId: rawBuffId, quantity },
    ]);
    const item = res.items[0];
    if (!item) {
      throw new AppUserError("Item Black Market tidak ditemukan.");
    }
    return {
      spec: item.spec,
      quantity: item.quantity,
      totalCost: res.totalCost,
      ownedAfter: item.ownedAfter,
      currentMoney: res.currentMoney,
    };
  }

  async buyBlackMarketBuffBatch(
    groupJid: string,
    userJid: string,
    requests: readonly BatchBuffRequest[],
  ): Promise<BuyBuffBatchResult> {
    if (requests.length === 0) {
      throw new AppUserError("Masukkan minimal 1 item Black Market yang ingin dibeli.");
    }

    const aggregated = new Map<BuffKey, { spec: BlackMarketBuffSpec; quantity: number }>();
    for (const req of requests) {
      const key = req.buffId.trim().toLowerCase() as BuffKey;
      const spec = BLACK_MARKET_MAP.get(key);
      if (!spec) {
        const ids = BUFF_KEYS.join(", ");
        throw new AppUserError(
          `Item Black Market "${req.buffId}" tidak ditemukan. Pilihan: ${ids}.`,
        );
      }
      if (!Number.isInteger(req.quantity) || req.quantity <= 0 || req.quantity > 10) {
        throw new AppUserError("Jumlah pembelian item Black Market harus antara 1 sampai 10.");
      }

      const prev = aggregated.get(key);
      const nextQty = (prev?.quantity ?? 0) + req.quantity;
      if (nextQty > 10) {
        throw new AppUserError(`Total pembelian *${spec.label}* dalam 1 transaksi maksimal 10.`);
      }
      aggregated.set(key, { spec, quantity: nextQty });
    }

    const orderList = Array.from(aggregated.values());
    const discountActive = isFlashWeatherActive(groupJid, "diskon_bm");
    let totalCost = 0n;
    const itemDeltas: Record<string, number> = {};
    const unitPriceBySpec = new Map<BuffKey, bigint>();
    for (const entry of orderList) {
      const unitPrice = discountActive ? (entry.spec.price * 75n) / 100n : entry.spec.price;
      unitPriceBySpec.set(entry.spec.id, unitPrice);
      totalCost += unitPrice * BigInt(entry.quantity);
      itemDeltas[entry.spec.itemKey] = entry.quantity;
    }

    const correlationId = generateCorrelationId();
    const note =
      orderList.length === 1 && orderList[0]
        ? `bm_buy_${orderList[0].spec.id}`
        : `bm_buy_batch:${orderList.map((o) => `${o.spec.id}x${String(o.quantity)}`).join(",")}`;

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      if (profile.moneyBalance < totalCost) {
        const summary = orderList.map((o) => `${String(o.quantity)}x ${o.spec.label}`).join(", ");
        throw new AppUserError(
          `Uang dompet kurang! Harga ${summary} = *${formatRupiah(totalCost)}*, dompetmu ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, Date.now(), "bertransaksi di Black Market");
      const nextState = withItemsDelta(state, itemDeltas);
      const res = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: totalCost } },
        data: {
          moneyBalance: { decrement: totalCost },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (res.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup untuk transaksi Black Market.");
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
          note,
        },
        tx,
      );

      return {
        items: orderList.map((entry) => {
          const effectiveUnit = unitPriceBySpec.get(entry.spec.id) ?? entry.spec.price;
          return {
            spec: discountActive ? { ...entry.spec, price: effectiveUnit } : entry.spec,
            quantity: entry.quantity,
            subtotalCost: effectiveUnit * BigInt(entry.quantity),
            ownedAfter: nextState.items[entry.spec.itemKey] ?? 0,
          };
        }),
        totalCost,
        currentMoney: updated.moneyBalance,
      };
    });
  }

  async useBlackMarketBuff(
    groupJid: string,
    userJid: string,
    rawBuffId: string,
    nowMs: number = Date.now(),
  ): Promise<UseBuffResult> {
    const res = await this.useBlackMarketBuffBatch(groupJid, userJid, rawBuffId, 1, nowMs);
    const first = res.activated[0];
    if (!first) {
      throw new AppUserError("Gagal mengaktifkan buff.");
    }
    return {
      spec: first.spec,
      remainingOwned: first.remainingOwned,
      activeRemainingMs: first.activeRemainingMs,
    };
  }

  async useBlackMarketBuffBatch(
    groupJid: string,
    userJid: string,
    rawTarget: string,
    requestedCount: number | "all" = 1,
    nowMs: number = Date.now(),
  ): Promise<UseBuffBatchResult> {
    if (
      requestedCount !== "all" &&
      (!Number.isInteger(requestedCount) || requestedCount <= 0 || requestedCount > 50)
    ) {
      throw new AppUserError("Jumlah pemakaian buff harus antara 1 sampai 50 atau 'all'.");
    }

    const normalizedTarget = rawTarget.trim().toLowerCase();
    const isAllTarget = normalizedTarget === "all" || normalizedTarget === "semua";
    let singleSpec: BlackMarketBuffSpec | undefined;
    if (!isAllTarget) {
      singleSpec = BLACK_MARKET_MAP.get(normalizedTarget as BuffKey);
      if (!singleSpec) {
        const ids = BUFF_KEYS.join(", ");
        throw new AppUserError(`Buff "${rawTarget}" tidak dikenal. Pilihan: ${ids}, atau all.`);
      }
    }

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      let nextState = parseRpgState(profile.rpgState);
      const candidates = singleSpec ? [singleSpec] : BLACK_MARKET_CATALOG;
      const activated: UseBuffBatchResult["activated"] = [];
      const skippedMaxed: BlackMarketBuffSpec[] = [];

      for (const spec of candidates) {
        const owned = nextState.items[spec.itemKey] ?? 0;
        if (owned <= 0) {
          if (singleSpec) {
            throw new AppUserError(
              `Kamu belum punya *${spec.label}*! Beli dulu di *.belibuff ${spec.id}*.`,
            );
          }
          continue;
        }

        let curUntil = nextState.buffs[spec.id];
        if (Math.max(0, curUntil - nowMs) >= BUFF_MAX_STACK_MS) {
          if (singleSpec) {
            throw new AppUserError(
              `*${spec.label}* sudah aktif di durasi maksimal (6 jam). Pakai lagi nanti setelah durasinya turun!`,
            );
          }
          skippedMaxed.push(spec);
          continue;
        }

        const maxAllowed = requestedCount === "all" ? owned : Math.min(owned, requestedCount);
        let usedCount = 0;
        while (usedCount < maxAllowed && curUntil - nowMs < BUFF_MAX_STACK_MS) {
          const baseStart = Math.max(nowMs, curUntil);
          curUntil = Math.min(nowMs + BUFF_MAX_STACK_MS, baseStart + BUFF_DURATION_MS);
          usedCount += 1;
        }

        if (usedCount <= 0) {
          skippedMaxed.push(spec);
          continue;
        }

        nextState = withBuffUntil(
          withItemDelta(nextState, spec.itemKey, -usedCount),
          spec.id,
          curUntil,
        );
        const activeRemainingMs = Math.max(0, curUntil - nowMs);
        activated.push({
          spec,
          usedCount,
          remainingOwned: nextState.items[spec.itemKey] ?? 0,
          activeRemainingMs,
          reachedCap: activeRemainingMs >= BUFF_MAX_STACK_MS,
        });
      }

      if (activated.length === 0) {
        if (skippedMaxed.length > 0) {
          throw new AppUserError(
            "Semua buff yang kamu punya sudah mencapai batas durasi maksimal (6 jam).",
          );
        }
        throw new AppUserError(
          "Stok buff di tas kamu masih kosong! Beli dulu di *.blackmarket* atau *.belibuff all*.",
        );
      }

      await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: { rpgState: serializeRpgState(nextState) },
      });

      return { activated, skippedMaxed };
    });
  }
}
