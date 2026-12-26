import { MAX_BOUNTIES_PER_GROUP } from "./raid.constants";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertPlayerFree } from "../economy/playerStatus.guard";
import { assertBountyTargetCooldownClear, recordWeeklyBountyPost } from "../economy/p2pDailyUsage";
import {
  assertActiveChatForP2pTransfer,
  assertEligibleForP2pEconomy,
  assertWealthTaxClearForP2p,
  P2P_VALUE_TRANSFER_MIN_MESSAGES,
} from "../economy/p2pSecurity.guard";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { formatRupiah, MAX_SAFE_MONEY_BIGINT, minBigInt } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { resolveEffectiveLevel } from "../../member/level.service";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { parseRpgState, serializeRpgState } from "../rpgState";
import { BOUNTY_MIN_AMOUNT, BOUNTY_MAX_AMOUNT, BOUNTY_TTL_MS } from "./raid.constants";
import type { BountyEntry, PostBountyResult } from "./raid.types";
import { BlackMarket } from "./blackMarket";

export abstract class BountyBoard extends BlackMarket {
  // ======================== 5. SAYEMBARA BURONAN (BOUNTY) ========================

  async postBounty(
    groupJid: string,
    posterJid: string,
    targetJid: string,
    amount: bigint,
    nowMs: number = Date.now(),
  ): Promise<PostBountyResult> {
    const normPoster = normalizeUserJid(posterJid);
    const normTarget = normalizeUserJid(targetJid);
    if (!normPoster || !normTarget || normPoster === normTarget) {
      throw new AppUserError("Tidak bisa memasang sayembara buronan pada diri sendiri.");
    }
    if (amount < BOUNTY_MIN_AMOUNT || amount > BOUNTY_MAX_AMOUNT) {
      throw new AppUserError(
        `Nominal sayembara harus antara *${formatRupiah(BOUNTY_MIN_AMOUNT)}* sampai *${formatRupiah(BOUNTY_MAX_AMOUNT)}*.`,
      );
    }

    const correlationId = generateCorrelationId();

    return this.bountyMutex.run(groupJid, async () => {
      await this.hydrateGroupBountyState(groupJid);
      await this.sweepAndRefundExpiredBounties(groupJid, nowMs);

      return this.db.$transaction(async (tx) => {
        await this.lockBountyStateInTx(tx, groupJid);
        await lockMemberProfilesInTx(tx, groupJid, normPoster, normTarget);
        await this.hydrateGroupBountyState(groupJid, tx, true);
        this.sweepBounties(nowMs);

        const groupBoard = this.bountiesByGroup.get(groupJid) ?? new Map<string, BountyEntry>();
        if (!groupBoard.has(normTarget) && groupBoard.size >= MAX_BOUNTIES_PER_GROUP) {
          throw new AppUserError(
            `Papan buronan grup sudah penuh (${String(MAX_BOUNTIES_PER_GROUP)} target). Buru buronan yang ada dulu!`,
          );
        }

        const poster = await this.profileRepo.findOrCreate(groupJid, normPoster, tx);
        const target = await this.profileRepo.findOrCreate(groupJid, normTarget, tx);
        const posterState = assertEligibleForP2pEconomy(poster, nowMs, "Pemasang");
        assertPlayerFree(posterState, nowMs, "memasang sayembara buronan");
        assertWealthTaxClearForP2p(posterState, "Pemasang");
        assertActiveChatForP2pTransfer(poster, P2P_VALUE_TRANSFER_MIN_MESSAGES, "Pemasang");

        const targetState = assertEligibleForP2pEconomy(target, nowMs, "Target");
        assertActiveChatForP2pTransfer(target, P2P_VALUE_TRANSFER_MIN_MESSAGES, "Target");
        assertBountyTargetCooldownClear(targetState.bountyActivity, nowMs);

        const existing = groupBoard.get(normTarget);
        const existingAmount = existing?.amount ?? 0n;
        if (existingAmount + amount > BOUNTY_MAX_AMOUNT) {
          const roomLeft =
            BOUNTY_MAX_AMOUNT > existingAmount ? BOUNTY_MAX_AMOUNT - existingAmount : 0n;
          throw new AppUserError(
            `Total bounty aktif pada 1 target maksimal *${formatRupiah(BOUNTY_MAX_AMOUNT)}* (saat ini: ${formatRupiah(existingAmount)}, sisa ruang: ${formatRupiah(roomLeft)}).`,
          );
        }

        if (poster.moneyBalance < amount) {
          throw new AppUserError(
            `Uang dompet kurang! Butuh *${formatRupiah(amount)}*, dompetmu ${formatRupiah(poster.moneyBalance)}.`,
          );
        }

        const nextPosterActivity = recordWeeklyBountyPost(
          posterState.bountyActivity,
          resolveEffectiveLevel(poster),
          amount,
          new Date(nowMs),
        );
        const nextPosterState = {
          ...parseRpgState(poster.rpgState),
          bountyActivity: nextPosterActivity,
        };

        const debit = await tx.groupMemberProfile.updateMany({
          where: { id: poster.id, moneyBalance: { gte: amount } },
          data: {
            moneyBalance: { decrement: amount },
            rpgState: serializeRpgState(nextPosterState),
          },
        });
        if (debit.count === 0) {
          throw new AppUserError("Saldo dompet tidak cukup untuk memasang bounty.");
        }

        const updatedPoster = await tx.groupMemberProfile.findUniqueOrThrow({
          where: { id: poster.id },
        });
        await this.txRepo.create(
          {
            profileId: poster.id,
            groupJid,
            userJid: normPoster,
            targetUserJid: normTarget,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.RPG_LOSS,
            amount: -amount,
            balanceBefore: poster.moneyBalance,
            balanceAfter: updatedPoster.moneyBalance,
            correlationId,
            note: "bounty_post",
          },
          tx,
        );

        const nextContributors: Record<string, string> = existing?.contributors
          ? { ...existing.contributors }
          : existing?.lastPosterJid
            ? { [existing.lastPosterJid]: existing.amount.toString() }
            : {};
        const prevPosterContrib = nextContributors[normPoster]
          ? BigInt(nextContributors[normPoster])
          : 0n;
        nextContributors[normPoster] = (prevPosterContrib + amount).toString();

        const nextEntry: BountyEntry = existing
          ? {
              ...existing,
              amount: minBigInt(MAX_SAFE_MONEY_BIGINT, existing.amount + amount),
              postersCount: existing.postersCount + 1,
              lastPosterJid: normPoster,
              contributors: nextContributors,
              expiresAt: nowMs + BOUNTY_TTL_MS,
            }
          : {
              groupJid,
              targetJid: normTarget,
              amount,
              postersCount: 1,
              lastPosterJid: normPoster,
              contributors: nextContributors,
              createdAt: nowMs,
              expiresAt: nowMs + BOUNTY_TTL_MS,
            };

        groupBoard.set(normTarget, nextEntry);
        this.bountiesByGroup.set(groupJid, groupBoard);
        this.evictBountyGroupsIfNeeded();
        await this.persistGroupBountyState(groupJid, tx);

        return {
          targetJid: normTarget,
          addedAmount: amount,
          totalBounty: nextEntry.amount,
          posterMoney: updatedPoster.moneyBalance,
          expiresAt: nextEntry.expiresAt,
        };
      });
    });
  }

  listBounties(groupJid: string, nowMs: number = Date.now()): BountyEntry[] {
    this.sweepBounties(nowMs);
    const board = this.bountiesByGroup.get(groupJid);
    if (!board || board.size === 0) return [];
    return Array.from(board.values()).sort((a, b) =>
      a.amount === b.amount ? b.expiresAt - a.expiresAt : a.amount < b.amount ? 1 : -1,
    );
  }

  async loadBounties(groupJid: string, nowMs: number = Date.now()): Promise<BountyEntry[]> {
    return this.bountyMutex.run(groupJid, async () => {
      await this.hydrateGroupBountyState(groupJid);
      await this.sweepAndRefundExpiredBounties(groupJid, nowMs);
      const changed = this.sweepBounties(nowMs);
      if (changed) {
        await this.persistGroupBountyState(groupJid);
      }
      return this.listBounties(groupJid, nowMs);
    });
  }
}
