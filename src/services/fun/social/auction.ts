import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { lockTenantOperation } from "../../../repositories/economyLocks.repository";
import { clampMoneyCredit, formatRupiah, percentOfBigInt } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { KeyedMutex } from "../../../utils/keyedMutex";
import { extractGroupEventStateObject, writeGroupEventSectionInTx } from "../../group/groupEventState.store";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { resolveEffectiveLevel } from "../../member/level.service";
import { creditTreasuryInTx } from "../../rpg/autoWealthTax";
import { lockMemberProfilesInTx } from "../../rpg/economy/concurrencyLock.helper";
import { applyIncomePolicyInTx } from "../../rpg/economy/incomePolicy.service";
import {
  assertAndRecordAuctionPair,
  assertAuctionProceedsQuota,
} from "../../rpg/economy/p2pDailyUsage";
import { serializeRpgState } from "../../rpg/rpgState";
import {
  assertAuctionParticipantEligible,
  parsePersistedAuctionSection,
} from "./auction.persistence";
import { ClanMembership } from "./clanMembership";
import { AUCTION_MIN_START, AUCTION_TTL_MS, MAX_AUCTIONS } from "./social.constants";
import type { GroupAuctionSession } from "./social.types";

export abstract class Auction extends ClanMembership {
  private readonly auctionMutex = new KeyedMutex();
  // ======================== LELANG GRUP ========================

  getAuction(groupJid: string, nowMs = Date.now()): GroupAuctionSession | null {
    this.sweepAuctions(nowMs);
    return this.auctions.get(groupJid) ?? null;
  }

  async loadAuction(groupJid: string, nowMs = Date.now()): Promise<GroupAuctionSession | null> {
    await this.hydrateAuction(groupJid);
    const had = this.auctions.has(groupJid);
    const current = this.getAuction(groupJid, nowMs);
    if (had && !current) {
      await this.persistAuction(groupJid);
    }
    return current;
  }

  async openAuctionPersisted(
    groupJid: string,
    sellerJid: string,
    rawItemName: string,
    startPrice: bigint,
    nowMs = Date.now(),
  ): Promise<GroupAuctionSession> {
    return this.auctionMutex.run(groupJid, async () => {
      await this.hydrateAuction(groupJid);
      const seller = await this.profileRepo.findOrCreate(groupJid, normalizeUserJid(sellerJid));
      const sellerState = assertAuctionParticipantEligible(seller, "Penjual", nowMs);
      assertAuctionProceedsQuota(
        sellerState.dailyAuction,
        resolveEffectiveLevel(seller),
        startPrice,
        new Date(nowMs),
      );
      const session = this.openAuction(groupJid, sellerJid, rawItemName, startPrice, nowMs);
      await this.persistAuction(groupJid);
      return session;
    });
  }

  async cancelAuctionPersisted(
    groupJid: string,
    actorJid: string,
    isAdminOrOwner: boolean,
    nowMs = Date.now(),
  ): Promise<GroupAuctionSession> {
    return this.auctionMutex.run(groupJid, async () => {
      await this.hydrateAuction(groupJid);
      const session = this.cancelAuction(groupJid, actorJid, isAdminOrOwner, nowMs);
      await this.persistAuction(groupJid);
      return session;
    });
  }

  openAuction(
    groupJid: string,
    sellerJid: string,
    rawItemName: string,
    startPrice: bigint,
    nowMs = Date.now(),
  ): GroupAuctionSession {
    this.sweepAuctions(nowMs);
    if (this.auctions.has(groupJid)) {
      throw new AppUserError("Masih ada lelang aktif di grup ini! Cek dengan *.lelang info*.");
    }

    const itemName = rawItemName.replace(/\s+/g, " ").trim();
    if (itemName.length < 2 || itemName.length > 60) {
      throw new AppUserError("Nama barang lelang harus 2-60 karakter.");
    }
    if (startPrice < AUCTION_MIN_START) {
      throw new AppUserError(`Harga pembukaan lelang minimal ${formatRupiah(AUCTION_MIN_START)}.`);
    }

    if (this.auctions.size >= MAX_AUCTIONS) {
      const oldest = this.auctions.keys().next().value;
      if (oldest) this.auctions.delete(oldest);
    }

    const session: GroupAuctionSession = {
      groupJid,
      sellerJid: normalizeUserJid(sellerJid),
      itemName,
      startPrice,
      currentBid: startPrice,
      highestBidderJid: null,
      createdAt: nowMs,
      expiresAt: nowMs + AUCTION_TTL_MS,
    };
    this.auctions.set(groupJid, session);
    return session;
  }

  async placeBid(
    groupJid: string,
    bidderJid: string,
    amount: bigint,
    nowMs = Date.now(),
  ): Promise<GroupAuctionSession> {
    return this.auctionMutex.run(groupJid, async () => {
      await this.hydrateAuction(groupJid);
      this.sweepAuctions(nowMs);
      const session = this.auctions.get(groupJid);
      if (!session) {
        throw new AppUserError(
          "Belum ada lelang aktif di grup ini. Buka dengan *.lelang buka <barang> | <harga>*.",
        );
      }

      const normBidder = normalizeUserJid(bidderJid);
      if (normBidder === session.sellerJid) {
        throw new AppUserError("Penjual tidak boleh menawar barang lelangnya sendiri!");
      }

      const minAllowed = session.highestBidderJid ? session.currentBid + 1n : session.startPrice;
      if (amount < minAllowed) {
        throw new AppUserError(
          `Tawaran harus minimal ${formatRupiah(minAllowed)} (harga saat ini: ${formatRupiah(session.currentBid)}).`,
        );
      }

      const bidderProfile = await this.profileRepo.findOrCreate(groupJid, normBidder);
      const bidderState = assertAuctionParticipantEligible(bidderProfile, "Penawar", nowMs);
      if (bidderProfile.moneyBalance < amount) {
        throw new AppUserError(
          `Uang dompetmu belum cukup untuk menawar ${formatRupiah(amount)} (dompet: ${formatRupiah(bidderProfile.moneyBalance)}).`,
        );
      }

      const sellerProfile = await this.profileRepo.findOrCreate(groupJid, session.sellerJid);
      const sellerState = assertAuctionParticipantEligible(sellerProfile, "Penjual", nowMs);
      assertAuctionProceedsQuota(
        sellerState.dailyAuction,
        resolveEffectiveLevel(sellerProfile),
        amount,
        new Date(nowMs),
      );
      assertAndRecordAuctionPair(bidderState.dailyAuction, session.sellerJid, nowMs);

      session.currentBid = amount;
      session.highestBidderJid = normBidder;
      session.expiresAt = nowMs + AUCTION_TTL_MS;
      await this.persistAuction(groupJid);
      return session;
    });
  }

  async closeAuction(
    groupJid: string,
    actorJid: string,
    isAdminOrOwner: boolean,
    nowMs = Date.now(),
  ): Promise<{ session: GroupAuctionSession; settled: boolean }> {
    return this.auctionMutex.run(groupJid, async () => {
      await this.hydrateAuction(groupJid);
      this.sweepAuctions(nowMs);
      const session = this.auctions.get(groupJid);
      if (!session) {
        throw new AppUserError("Tidak ada lelang aktif di grup ini.");
      }

      const normActor = normalizeUserJid(actorJid);
      if (!isAdminOrOwner && normActor !== session.sellerJid) {
        throw new AppUserError("Hanya pembuat lelang atau Admin yang bisa menutup lelang.");
      }

      if (!session.highestBidderJid) {
        this.auctions.delete(groupJid);
        await this.persistAuction(groupJid);
        return { session, settled: false };
      }

      const winnerJid = session.highestBidderJid;
      const price = session.currentBid;
      const correlationId = generateCorrelationId();

      const persisted = await this.db.$transaction(async (tx) => {
        if (await lockTenantOperation(tx, groupJid, "auction")) {
          const tenant = await tx.tenantGroup?.findUnique({ where: { groupJid } });
          const raw = extractGroupEventStateObject(tenant?.groupEventState).auction;
          const current = parsePersistedAuctionSection(groupJid, raw);
          if (
            current?.createdAt !== session.createdAt ||
            current.highestBidderJid !== winnerJid ||
            current.currentBid !== price
          ) {
            throw new AppUserError("Status lelang sudah berubah. Periksa kembali lelang grup.");
          }
        }
        await lockMemberProfilesInTx(tx, groupJid, winnerJid, session.sellerJid);
        const buyer = await this.profileRepo.findOrCreate(groupJid, winnerJid, tx);
        const buyerState = assertAuctionParticipantEligible(buyer, "Penawar", nowMs);
        if (buyer.moneyBalance < price) {
          throw new AppUserError(
            `Saldo penawar tertinggi (@${winnerJid.split("@")[0] ?? winnerJid}) sudah tidak cukup untuk membayar ${formatRupiah(price)}. Lelang dibatalkan.`,
          );
        }
        const seller = await this.profileRepo.findOrCreate(groupJid, session.sellerJid, tx);
        const sellerState = assertAuctionParticipantEligible(seller, "Penjual", nowMs);

        const nextSellerAuction = assertAuctionProceedsQuota(
          sellerState.dailyAuction,
          resolveEffectiveLevel(seller),
          price,
          new Date(nowMs),
        );
        const nextBuyerAuction = assertAndRecordAuctionPair(
          buyerState.dailyAuction,
          session.sellerJid,
          nowMs,
        );

        const treasuryFee = percentOfBigInt(price, 5);
        const sellerProceeds = price - treasuryFee;
        const sellerCredit = clampMoneyCredit(seller.moneyBalance, sellerProceeds);

        const updatedBuyer = await tx.groupMemberProfile.update({
          where: { id: buyer.id },
          data: {
            moneyBalance: { decrement: price },
            rpgState: serializeRpgState({ ...buyerState, dailyAuction: nextBuyerAuction }),
          },
        });
        const updatedSeller = await tx.groupMemberProfile.update({
          where: { id: seller.id },
          data: {
            moneyBalance: { increment: sellerCredit },
            totalMoneyEarned: { increment: sellerCredit },
            rpgState: serializeRpgState({ ...sellerState, dailyAuction: nextSellerAuction }),
          },
        });
        if (treasuryFee > 0n) {
          await creditTreasuryInTx(tx, groupJid, treasuryFee);
        }

        await this.txRepo.create(
          {
            profileId: buyer.id,
            groupJid,
            userJid: winnerJid,
            targetUserJid: session.sellerJid,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.GIFT_SENT,
            amount: -price,
            balanceBefore: buyer.moneyBalance,
            balanceAfter: updatedBuyer.moneyBalance,
            correlationId,
            note: `auction_buy:${session.itemName}`,
          },
          tx,
        );
        await this.txRepo.create(
          {
            profileId: seller.id,
            groupJid,
            userJid: session.sellerJid,
            targetUserJid: winnerJid,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.GIFT_RECEIVED,
            amount: sellerCredit,
            balanceBefore: seller.moneyBalance,
            balanceAfter: updatedSeller.moneyBalance,
            correlationId,
            note: `auction_sell:${session.itemName}`,
          },
          tx,
        );
        await applyIncomePolicyInTx({
          tx,
          profile: updatedSeller,
          grossIncome: sellerCredit,
          correlationId,
          txRepo: this.txRepo,
          now: new Date(nowMs),
          debtAlreadySettled: true,
          pendingTaxAlreadySettled: true,
        });
        return writeGroupEventSectionInTx(tx, tx.tenantGroup, groupJid, "auction", null);
      });

      this.auctions.delete(groupJid);
      if (!persisted) await this.persistAuction(groupJid);
      return { session, settled: true };
    });
  }

  cancelAuction(
    groupJid: string,
    actorJid: string,
    isAdminOrOwner: boolean,
    nowMs = Date.now(),
  ): GroupAuctionSession {
    this.sweepAuctions(nowMs);
    const session = this.auctions.get(groupJid);
    if (!session) {
      throw new AppUserError("Tidak ada lelang aktif di grup ini.");
    }
    const normActor = normalizeUserJid(actorJid);
    if (!isAdminOrOwner && normActor !== session.sellerJid) {
      throw new AppUserError("Hanya pembuat lelang atau Admin yang bisa membatalkan lelang.");
    }
    this.auctions.delete(groupJid);
    return session;
  }

  private sweepAuctions(nowMs: number): void {
    for (const [k, a] of this.auctions.entries()) {
      if (a.expiresAt <= nowMs) this.auctions.delete(k);
    }
  }
}
