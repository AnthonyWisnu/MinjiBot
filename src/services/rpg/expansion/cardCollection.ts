import { applyIncomePolicyInTx } from "../economy/incomePolicy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { clampMoneyCredit, formatRupiah } from "../../../utils/currency";
import { toWibDateKey } from "../../../utils/wibDate";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import {
  GACHA_CARD_MAP,
  GACHA_CARDS,
  GACHA_PULL_PRICE,
  rollGachaCard,
  type GachaCardSpec,
} from "../rpgExpansionCatalog";
import {
  parseRpgState,
  reserveCappedDailyXp,
  serializeRpgState,
  withCardDelta,
} from "../rpgState";
import { MAX_GACHA_CARD_BATCH } from "./expansion.constants";
import type {
  GachaPullResult,
  GachaPullBatchItem,
  GachaPullBatchResult,
  CardCollectionOverview,
} from "./expansion.types";
import { Portfolio } from "./portfolio";

export abstract class CardCollection extends Portfolio {
  async pullGachaCard(
    groupJid: string,
    userJid: string,
    randomValue?: number,
  ): Promise<GachaPullResult> {
    const res = await this.pullGachaCardBatch(
      groupJid,
      userJid,
      1,
      randomValue !== undefined ? [randomValue] : undefined,
    );
    const first = res.pulls[0];
    if (!first) {
      throw new AppUserError("Gagal menarik kartu gacha.");
    }
    return {
      card: first.card,
      isNew: first.isNew,
      ownedCopies: first.ownedCopies,
      cost: GACHA_PULL_PRICE,
      cashback: first.cashback,
      xpAwarded: res.xpAwarded,
      uniqueOwned: res.uniqueOwned,
      totalCatalog: res.totalCatalog,
      currentMoney: res.currentMoney,
    };
  }

  async pullGachaCardBatch(
    groupJid: string,
    userJid: string,
    count = 1,
    randomValues?: readonly number[],
  ): Promise<GachaPullBatchResult> {
    if (!Number.isInteger(count) || count < 1 || count > MAX_GACHA_CARD_BATCH) {
      throw new AppUserError(
        `Jumlah tarik gacha kartu harus antara 1 sampai ${String(MAX_GACHA_CARD_BATCH)}.`,
      );
    }

    const correlationId = generateCorrelationId();
    const totalCost = GACHA_PULL_PRICE * BigInt(count);
    const rarityPriority: Record<GachaCardSpec["rarity"], number> = {
      UR: 0,
      SSR: 1,
      SR: 2,
      R: 3,
    };

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      if (profile.moneyBalance < totalCost) {
        throw new AppUserError(
          `Dompet tidak cukup untuk ${String(count)}x gacha kartu! Biaya: ${formatRupiah(totalCost)}, dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      let nextState = parseRpgState(profile.rpgState);
      const pulls: GachaPullBatchItem[] = [];
      let totalCashback = 0n;

      for (let i = 0; i < count; i += 1) {
        const card = rollGachaCard(randomValues?.[i]);
        const prevCopies = nextState.cards[card.id] ?? 0;
        const isNew = prevCopies === 0;
        const cashback = isNew ? 0n : card.duplicateCashback;
        nextState = withCardDelta(nextState, card.id, 1);
        totalCashback += cashback;
        pulls.push({
          card,
          isNew,
          ownedCopies: prevCopies + 1,
          cashback,
        });
      }

      const rawXp = 80 * count;
      const xpReservation = reserveCappedDailyXp(nextState, toWibDateKey(new Date()), "paidSinkXp", rawXp);
      const effectiveXpAwarded = xpReservation.xpGranted;
      nextState = xpReservation.nextState;

      const netDebit = totalCost > totalCashback ? totalCost - totalCashback : 0n;
      const netCredit = totalCashback > totalCost ? totalCashback - totalCost : 0n;

      if (netDebit > 0n) {
        const res = await tx.groupMemberProfile.updateMany({
          where: { id: profile.id, moneyBalance: { gte: totalCost } },
          data: {
            moneyBalance: { decrement: netDebit },
            experience: { increment: effectiveXpAwarded },
            rpgState: serializeRpgState(nextState),
          },
        });
        if (res.count === 0) {
          throw new AppUserError("Saldo dompet tidak mencukupi saat gacha kartu.");
        }
      } else {
        const clamped = clampMoneyCredit(profile.moneyBalance, netCredit);
        const res = await tx.groupMemberProfile.updateMany({
          where: { id: profile.id, moneyBalance: { gte: totalCost } },
          data: {
            moneyBalance: { increment: clamped },
            totalMoneyEarned: { increment: clamped },
            experience: { increment: effectiveXpAwarded },
            rpgState: serializeRpgState(nextState),
          },
        });
        if (res.count === 0) {
          throw new AppUserError("Saldo dompet tidak mencukupi saat gacha kartu.");
        }
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({
        where: { id: profile.id },
      });

      const firstPull = pulls[0];
      const note =
        count === 1 && firstPull
          ? `gacha_card:${firstPull.card.id}:${firstPull.isNew ? "new" : "dup"}`
          : `gacha_card_batch:x${String(count)}`;

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: totalCashback - totalCost,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note,
        },
        tx,
      );

      const sortedByHighlight = [...pulls].sort((a, b) => {
        const ra = rarityPriority[a.card.rarity];
        const rb = rarityPriority[b.card.rarity];
        if (ra !== rb) return ra - rb;
        if (a.isNew !== b.isNew) return a.isNew ? -1 : 1;
        return b.card.power - a.card.power;
      });
      const featuredPull = sortedByHighlight[0];
      if (!featuredPull) {
        throw new AppUserError("Gagal menarik kartu gacha.");
      }

      const settledProfile = await applyIncomePolicyInTx({
        tx,
        profile: updated,
        grossIncome: updated.moneyBalance - profile.moneyBalance,
        correlationId,
        txRepo: this.txRepo,
        now: new Date(),
      });
      return {
        pulls,
        featuredPull,
        count,
        totalCost,
        totalCashback,
        netDelta: totalCashback - totalCost,
        xpAwarded: effectiveXpAwarded,
        uniqueOwned: Object.keys(nextState.cards).length,
        totalCatalog: GACHA_CARDS.length,
        currentMoney: settledProfile.moneyBalance,
      };
    });
  }

  async getCardCollection(groupJid: string, userJid: string): Promise<CardCollectionOverview> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);
    const rarityOrder: Record<string, number> = { UR: 0, SSR: 1, SR: 2, R: 3 };
    const sortEntries = (rows: { card: GachaCardSpec; count: number }[]) =>
      rows.sort((a, b) => {
        const ra = rarityOrder[a.card.rarity] ?? 9;
        const rb = rarityOrder[b.card.rarity] ?? 9;
        return ra !== rb ? ra - rb : b.card.power - a.card.power;
      });

    const entries: { card: GachaCardSpec; count: number }[] = [];
    let totalCopies = 0;
    let totalPower = 0;
    for (const [id, count] of Object.entries(state.cards)) {
      const card = GACHA_CARD_MAP.get(id);
      if (!card || count <= 0) continue;
      entries.push({ card, count });
      totalCopies += count;
      totalPower += card.power;
    }
    sortEntries(entries);

    const albumEntries: { card: GachaCardSpec; count: number }[] = [];
    let albumTotalCopies = 0;
    for (const [id, count] of Object.entries(state.permanentAlbum)) {
      const card = GACHA_CARD_MAP.get(id);
      if (!card || count <= 0) continue;
      albumEntries.push({ card, count });
      albumTotalCopies += count;
    }
    sortEntries(albumEntries);

    return {
      uniqueOwned: entries.length,
      totalCatalog: GACHA_CARDS.length,
      totalCopies,
      totalPower,
      entries,
      albumUniqueOwned: albumEntries.length,
      albumTotalCopies,
      albumEntries,
    };
  }
}
