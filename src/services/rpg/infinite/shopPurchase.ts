import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { formatRupiah } from "../../../utils/currency";
import { toWibDateKey } from "../../../utils/wibDate";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertPlayerFree } from "../economy/playerStatus.guard";
import type { SHOP_CATALOG} from "../rpgCatalog";
import { SHOP_ITEM_MAP } from "../rpgCatalog";
import {
  parseRpgState,
  serializeRpgState,
  withCrateDelta,
  withDailyShopCrateBuy,
  withDailyShopRareBuy,
  withItemsDelta,
} from "../rpgState";
import {
  MAX_DAILY_SHOP_BATUTEMPA_BUY,
  MAX_DAILY_SHOP_BERLIAN_BUY,
  MAX_DAILY_SHOP_CRATE_BUY,
  MAX_SHOP_QTY,
} from "./infinite.constants";
import type { ShopTradeResult, ShopBuyBatchRequest, ShopBuyBatchResult } from "./adventureAndShop.types";
import { Alchemy } from "./alchemy";

export abstract class ShopPurchase extends Alchemy {
  async shopBuy(
    groupJid: string,
    userJid: string,
    rawItemId: string,
    quantity = 1,
    now: Date = new Date(),
  ): Promise<ShopTradeResult> {
    const res = await this.shopBuyBatch(groupJid, userJid, [{ itemId: rawItemId, quantity }], now);
    const first = res.items[0];
    if (!first) {
      throw new AppUserError("Item tidak ditemukan di toko.");
    }
    return {
      mode: "buy",
      itemId: first.itemId,
      itemLabel: first.itemLabel,
      quantity: first.quantity,
      totalMoney: res.totalMoney,
      currentMoney: res.currentMoney,
      remainingQty: first.remainingQty,
    };
  }

  async shopBuyBatch(
    groupJid: string,
    userJid: string,
    requests: readonly ShopBuyBatchRequest[],
    now: Date = new Date(),
  ): Promise<ShopBuyBatchResult> {
    if (requests.length === 0) {
      throw new AppUserError("Masukkan minimal 1 item yang ingin dibeli di toko.");
    }

    const aggregated = new Map<string, { spec: (typeof SHOP_CATALOG)[number]; quantity: number }>();
    for (const req of requests) {
      const normalizedId = req.itemId.trim().toLowerCase();
      const spec = SHOP_ITEM_MAP.get(normalizedId);
      if (!spec) {
        throw new AppUserError(
          `Item "${req.itemId}" tidak ada di toko. Ketik *.shop list* untuk lihat daftar barang.`,
        );
      }
      if (spec.buyPrice === null) {
        throw new AppUserError(
          `${spec.label} tidak dijual di toko. Dapatkan lewat .berkebon, .adventure, atau .masak!`,
        );
      }
      if (!Number.isInteger(req.quantity) || req.quantity <= 0 || req.quantity > MAX_SHOP_QTY) {
        throw new AppUserError(`Jumlah pembelian harus antara 1 sampai ${String(MAX_SHOP_QTY)}.`);
      }

      const prev = aggregated.get(spec.id);
      const nextQty = (prev?.quantity ?? 0) + req.quantity;
      if (nextQty > MAX_SHOP_QTY) {
        throw new AppUserError(
          `Total pembelian *${spec.label}* maksimal ${String(MAX_SHOP_QTY)} per transaksi.`,
        );
      }
      aggregated.set(spec.id, { spec, quantity: nextQty });
    }

    const orderList = Array.from(aggregated.values());
    let totalCost = 0n;
    let totalCratesRequested = 0;
    for (const entry of orderList) {
      totalCost += (entry.spec.buyPrice ?? 0n) * BigInt(entry.quantity);
      if (entry.spec.isCrate) {
        totalCratesRequested += entry.quantity;
      }
    }

    const todayKey = toWibDateKey(now);
    const correlationId = generateCorrelationId();
    const note =
      orderList.length === 1 && orderList[0]
        ? `shop_buy_${orderList[0].spec.id}x${String(orderList[0].quantity)}`
        : `shop_buy_batch:${orderList.map((o) => `${o.spec.id}x${String(o.quantity)}`).join(",")}`;

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      if (profile.moneyBalance < totalCost) {
        const labelText =
          orderList.length === 1 && orderList[0]
            ? `${String(orderList[0].quantity)}x ${orderList[0].spec.label}`
            : orderList.map((o) => `${String(o.quantity)}x ${o.spec.label}`).join(", ");
        throw new AppUserError(
          `Uang dompet kurang! Harga ${labelText} = ${formatRupiah(totalCost)}, dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      let nextState = parseRpgState(profile.rpgState);
      assertPlayerFree(nextState, now.getTime(), "berbelanja di toko");
      if (totalCratesRequested > 0) {
        const boughtToday =
          nextState.dailyShopCrateBuy.dateKey === todayKey ? nextState.dailyShopCrateBuy.count : 0;
        const remainingQuota = Math.max(0, MAX_DAILY_SHOP_CRATE_BUY - boughtToday);
        if (totalCratesRequested > remainingQuota) {
          throw new AppUserError(
            remainingQuota <= 0
              ? `Batas pembelian peti di toko hari ini sudah habis (${String(MAX_DAILY_SHOP_CRATE_BUY)}/${String(MAX_DAILY_SHOP_CRATE_BUY)} peti, reset 00:00 WIB). Cari peti tambahan lewat *.adventure*, *.fight*, *.worldboss*, atau *.ekspedisipet*.`
              : `Batas beli peti di toko tersisa *${String(remainingQuota)} peti* lagi hari ini (maks ${String(MAX_DAILY_SHOP_CRATE_BUY)}/hari WIB).`,
          );
        }
        nextState = withDailyShopCrateBuy(
          nextState,
          todayKey,
          boughtToday + totalCratesRequested,
        );
      }

      const reqBerlian = aggregated.get("berlian")?.quantity ?? 0;
      const reqBatutempa = aggregated.get("batutempa")?.quantity ?? 0;
      if (reqBerlian > 0 || reqBatutempa > 0) {
        const rareSameDay = nextState.dailyShopRareBuy.dateKey === todayKey;
        const usedBerlian = rareSameDay ? nextState.dailyShopRareBuy.berlian : 0;
        const usedBatu = rareSameDay ? nextState.dailyShopRareBuy.batutempa : 0;
        const remBerlian = Math.max(0, MAX_DAILY_SHOP_BERLIAN_BUY - usedBerlian);
        const remBatu = Math.max(0, MAX_DAILY_SHOP_BATUTEMPA_BUY - usedBatu);

        if (reqBerlian > remBerlian) {
          throw new AppUserError(
            remBerlian <= 0
              ? `Katup Anti-Apes .toko: jatah *Berlian* hari ini sudah habis (${String(MAX_DAILY_SHOP_BERLIAN_BUY)}/${String(MAX_DAILY_SHOP_BERLIAN_BUY)}/hari WIB). Dapatkan Berlian tambahan lewat *.nambang* (Pickaxe Lv.10+)!`
              : `Jatah beli *Berlian* di .toko tersisa *${String(remBerlian)}* lagi hari ini (maks ${String(MAX_DAILY_SHOP_BERLIAN_BUY)}/hari WIB).`,
          );
        }
        if (reqBatutempa > remBatu) {
          throw new AppUserError(
            remBatu <= 0
              ? `Katup Anti-Apes .toko: jatah *Batu Tempa* hari ini sudah habis (${String(MAX_DAILY_SHOP_BATUTEMPA_BUY)}/${String(MAX_DAILY_SHOP_BATUTEMPA_BUY)}/hari WIB). Dapatkan tambahan lewat *.racik batutempa* atau Boss!`
              : `Jatah beli *Batu Tempa* di .toko tersisa *${String(remBatu)}* lagi hari ini (maks ${String(MAX_DAILY_SHOP_BATUTEMPA_BUY)}/hari WIB).`,
          );
        }

        nextState = withDailyShopRareBuy(
          nextState,
          todayKey,
          usedBerlian + reqBerlian,
          usedBatu + reqBatutempa,
        );
      }

      const itemDeltas: Record<string, number> = {};
      for (const entry of orderList) {
        if (entry.spec.isCrate) {
          nextState = withCrateDelta(nextState, entry.spec.isCrate, entry.quantity);
        } else {
          itemDeltas[entry.spec.id] = (itemDeltas[entry.spec.id] ?? 0) + entry.quantity;
        }
      }
      if (Object.keys(itemDeltas).length > 0) {
        nextState = withItemsDelta(nextState, itemDeltas);
      }

      const debitRes = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: totalCost } },
        data: {
          moneyBalance: { decrement: totalCost },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (debitRes.count === 0) {
        throw new AppUserError("Uang dompet tidak cukup saat memproses pembelian.");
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
        items: orderList.map((entry) => ({
          itemId: entry.spec.id,
          itemLabel: entry.spec.label,
          quantity: entry.quantity,
          subtotalMoney: (entry.spec.buyPrice ?? 0n) * BigInt(entry.quantity),
          remainingQty: entry.spec.isCrate
            ? nextState.crates[entry.spec.isCrate]
            : (nextState.items[entry.spec.id] ?? 0),
        })),
        totalMoney: totalCost,
        currentMoney: updated.moneyBalance,
      };
    });
  }
}
