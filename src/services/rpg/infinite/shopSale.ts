import { applyIncomePolicyInTx } from "../economy/incomePolicy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertPlayerFree } from "../economy/playerStatus.guard";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { clampMoneyCredit } from "../../../utils/currency";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { SHOP_CATALOG, SHOP_ITEM_MAP } from "../rpgCatalog";
import { parseRpgState, serializeRpgState, withCrateDelta, withItemDelta, withItemsDelta } from "../rpgState";
import { MAX_SHOP_QTY } from "./infinite.constants";
import type { ShopTradeResult, ShopSellAllScope, ShopSellAllResult } from "./adventureAndShop.types";
import { ShopPurchase } from "./shopPurchase";

export abstract class ShopSale extends ShopPurchase {
  async shopSell(
    groupJid: string,
    userJid: string,
    rawItemId: string,
    qtyOrAll: number | "all",
  ): Promise<ShopTradeResult> {
    if (
      qtyOrAll !== "all" &&
      (!Number.isInteger(qtyOrAll) || qtyOrAll <= 0 || qtyOrAll > MAX_SHOP_QTY)
    ) {
      throw new AppUserError(`Jumlah jual harus antara 1 sampai ${String(MAX_SHOP_QTY)} atau 'all'.`);
    }

    const spec = SHOP_ITEM_MAP.get(rawItemId.trim().toLowerCase());
    if (!spec) {
      throw new AppUserError(`Item "${rawItemId}" tidak ditemukan di daftar toko.`);
    }

    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, Date.now(), "menjual barang di toko");
      const owned = spec.isCrate ? state.crates[spec.isCrate] : (state.items[spec.id] ?? 0);
      const qtyToSell = qtyOrAll === "all" ? owned : qtyOrAll;

      if (owned <= 0 || qtyToSell <= 0 || qtyToSell > owned) {
        throw new AppUserError(`Kamu hanya punya ${String(owned)}x ${spec.label} di tas.`);
      }

      const rawProceeds = spec.sellPrice * BigInt(qtyToSell);
      const proceeds = clampMoneyCredit(profile.moneyBalance, rawProceeds);
      const nextState = spec.isCrate
        ? withCrateDelta(state, spec.isCrate, -qtyToSell)
        : withItemDelta(state, spec.id, -qtyToSell);

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          moneyBalance: { increment: proceeds },
          totalMoneyEarned: { increment: proceeds },
          rpgState: serializeRpgState(nextState),
        },
      });

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_EARN,
          amount: proceeds,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `shop_sell_${spec.id}x${String(qtyToSell)}`,
        },
        tx,
      );

      const remainingQty = spec.isCrate
        ? nextState.crates[spec.isCrate]
        : (nextState.items[spec.id] ?? 0);

      const settledProfile = await applyIncomePolicyInTx({
        tx, profile: updated, grossIncome: proceeds, correlationId: correlationId,
        txRepo: this.txRepo, now: new Date(),
      });
      return {
        mode: "sell",
        itemId: spec.id,
        itemLabel: spec.label,
        quantity: qtyToSell,
        totalMoney: proceeds,
        currentMoney: settledProfile.moneyBalance,
        remainingQty,
      };
    });
  }

  async shopSellAll(
    groupJid: string,
    userJid: string,
    scope: ShopSellAllScope = "food",
  ): Promise<ShopSellAllResult> {
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, Date.now(), "menjual barang di toko");
      const itemDeltas: Record<string, number> = {};
      const itemsSold: ShopSellAllResult["itemsSold"] = [];
      let totalQuantity = 0;
      let rawProceeds = 0n;

      for (const spec of SHOP_CATALOG) {
        const matchesScope =
          scope === "food"
            ? spec.category === "food"
            : scope === "material"
              ? spec.category === "material"
              : spec.category === "food" || spec.category === "material";
        if (!matchesScope || spec.isCrate) continue;

        const qty = state.items[spec.id] ?? 0;
        if (qty <= 0) continue;

        const subtotal = spec.sellPrice * BigInt(qty);
        itemDeltas[spec.id] = -qty;
        itemsSold.push({
          itemId: spec.id,
          itemLabel: spec.label,
          quantity: qty,
          subtotalMoney: subtotal,
        });
        totalQuantity += qty;
        rawProceeds += subtotal;
      }

      if (itemsSold.length === 0) {
        if (scope === "food") {
          throw new AppUserError(
            "Tidak ada hasil buruan/masakan/buah di tas untuk dijual. (Supplies, peti & bahan crafting tetap aman; pakai *.shop sellall bahan* untuk menjual bahan tambang/kayu).",
          );
        }
        if (scope === "material") {
          throw new AppUserError("Tidak ada bahan crafting (kayu/batu/besi/emas/berlian) di tas untuk dijual.");
        }
        throw new AppUserError(
          "Tidak ada item makanan atau bahan crafting di tas untuk dijual.",
        );
      }

      const proceeds = clampMoneyCredit(profile.moneyBalance, rawProceeds);
      const nextState = withItemsDelta(state, itemDeltas);

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          moneyBalance: { increment: proceeds },
          totalMoneyEarned: { increment: proceeds },
          rpgState: serializeRpgState(nextState),
        },
      });

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_EARN,
          amount: proceeds,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `shop_sellall_${scope}`,
        },
        tx,
      );

      const settledProfile = await applyIncomePolicyInTx({
        tx, profile: updated, grossIncome: proceeds, correlationId: correlationId,
        txRepo: this.txRepo, now: new Date(),
      });
      return {
        scope,
        itemsSold,
        totalQuantity,
        totalMoney: proceeds,
        currentMoney: settledProfile.moneyBalance,
      };
    });
  }
}
