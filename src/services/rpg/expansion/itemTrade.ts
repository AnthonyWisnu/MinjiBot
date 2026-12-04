import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { recordDailyTradeUsage } from "../economy/p2pDailyUsage";
import {
  assertActiveChatForP2pTransfer,
  assertEligibleForP2pEconomy,
  assertWealthTaxClearForP2p,
} from "../economy/p2pSecurity.guard";
import { TRANSFER_MIN_MESSAGES } from "../../member/wallet/wallet.constants";
import { AppUserError } from "../../../errors/appUserError";
import { SHOP_ITEM_MAP } from "../rpgCatalog";
import { GACHA_CARDS } from "../rpgExpansionCatalog";
import {
  CRATE_TYPES,
  serializeRpgState,
  withCardDelta,
  withCrateDelta,
  withItemDelta,
  type CrateType,
  type MemberRpgState,
} from "../rpgState";
import { MAX_TRADE_QTY } from "./expansion.constants";
import type { TradeItemResult } from "./expansion.types";
import { CardCollection } from "./cardCollection";

export abstract class ItemTrade extends CardCollection {
  async tradeItem(
    groupJid: string,
    senderJid: string,
    targetJid: string,
    rawItemKey: string,
    quantity: number,
    nowMs = Date.now(),
  ): Promise<TradeItemResult> {
    if (senderJid === targetJid) {
      throw new AppUserError("Kamu tidak bisa melakukan barter dengan dirimu sendiri.");
    }
    if (!Number.isInteger(quantity) || quantity <= 0 || quantity > MAX_TRADE_QTY) {
      throw new AppUserError(
        `Jumlah item barter harus bilangan bulat antara 1 sampai ${MAX_TRADE_QTY.toLocaleString("id-ID")}.`,
      );
    }

    const key = rawItemKey.trim().toLowerCase();
    const isCrate = (CRATE_TYPES as readonly string[]).includes(key);
    const cardBySerial = GACHA_CARDS.find(
      (c) => c.id === key || c.serial === key.replace(/^#/, "").padStart(3, "0"),
    );
    const shopItem = SHOP_ITEM_MAP.get(key);

    if (!isCrate && !cardBySerial && !shopItem) {
      throw new AppUserError(
        `Item "${rawItemKey}" tidak dikenali. Kamu bisa barter item tas (.inv), peti (common/uncommon/mythic/legendary), atau kode/nomor kartu (.koleksi).`,
      );
    }

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, senderJid, targetJid);
      const senderProfile = await this.profileRepo.findOrCreate(groupJid, senderJid, tx);
      const targetProfile = await this.profileRepo.findOrCreate(groupJid, targetJid, tx);
      const senderState = assertEligibleForP2pEconomy(senderProfile, nowMs);
      assertWealthTaxClearForP2p(senderState, "Akun pengirim");
      assertActiveChatForP2pTransfer(senderProfile, TRANSFER_MIN_MESSAGES, "Pengirim");

      const targetState = assertEligibleForP2pEconomy(targetProfile, nowMs);
      assertWealthTaxClearForP2p(targetState, "Akun penerima");
      assertActiveChatForP2pTransfer(targetProfile, TRANSFER_MIN_MESSAGES, "Penerima");

      const tradeType: "item" | "crate" | "card" = isCrate
        ? "crate"
        : cardBySerial
          ? "card"
          : "item";
      const tradeNow = new Date(nowMs);
      const nextDailyTradeOut = recordDailyTradeUsage(
        senderState.dailyTradeOut,
        tradeType,
        quantity,
        tradeNow,
        "kirim",
      );
      const nextDailyTradeIn = recordDailyTradeUsage(
        targetState.dailyTradeIn,
        tradeType,
        quantity,
        tradeNow,
        "terima",
      );

      let nextSenderState: MemberRpgState;
      let nextTargetState: MemberRpgState;
      let itemType: "item" | "crate" | "card";
      let itemLabel: string;
      let senderRemaining: number;
      let recipientTotal: number;

      if (isCrate) {
        const crateKey = key as CrateType;
        const owned = senderState.crates[crateKey];
        if (owned < quantity) {
          throw new AppUserError(
            `Peti ${crateKey} milikmu hanya ${String(owned)}, tidak cukup untuk kirim ${String(quantity)}.`,
          );
        }
        nextSenderState = withCrateDelta(senderState, crateKey, -quantity);
        nextTargetState = withCrateDelta(targetState, crateKey, quantity);
        itemType = "crate";
        itemLabel = `${crateKey.toUpperCase()} Crate`;
        senderRemaining = nextSenderState.crates[crateKey];
        recipientTotal = nextTargetState.crates[crateKey];
      } else if (cardBySerial) {
        const owned = senderState.cards[cardBySerial.id] ?? 0;
        if (owned < quantity) {
          throw new AppUserError(
            `Kartu [${cardBySerial.rarity}] ${cardBySerial.name} milikmu hanya ${String(owned)} lembar.`,
          );
        }
        nextSenderState = withCardDelta(senderState, cardBySerial.id, -quantity);
        nextTargetState = withCardDelta(targetState, cardBySerial.id, quantity);
        itemType = "card";
        itemLabel = `[${cardBySerial.rarity}] ${cardBySerial.name} (#${cardBySerial.serial})`;
        senderRemaining = nextSenderState.cards[cardBySerial.id] ?? 0;
        recipientTotal = nextTargetState.cards[cardBySerial.id] ?? 0;
      } else {
        const owned = senderState.items[key] ?? 0;
        if (owned < quantity) {
          throw new AppUserError(
            `Item ${shopItem?.label ?? key} milikmu hanya ${String(owned)}, tidak cukup untuk kirim ${String(quantity)}.`,
          );
        }
        nextSenderState = withItemDelta(senderState, key, -quantity);
        nextTargetState = withItemDelta(targetState, key, quantity);
        itemType = "item";
        itemLabel = shopItem?.label ?? key;
        senderRemaining = nextSenderState.items[key] ?? 0;
        recipientTotal = nextTargetState.items[key] ?? 0;
      }

      await tx.groupMemberProfile.update({
        where: { id: senderProfile.id },
        data: { rpgState: serializeRpgState({ ...nextSenderState, dailyTradeOut: nextDailyTradeOut }) },
      });
      await tx.groupMemberProfile.update({
        where: { id: targetProfile.id },
        data: { rpgState: serializeRpgState({ ...nextTargetState, dailyTradeIn: nextDailyTradeIn }) },
      });

      return {
        itemType,
        itemLabel,
        quantity,
        senderRemaining,
        recipientTotal,
      };
    });
  }
}
