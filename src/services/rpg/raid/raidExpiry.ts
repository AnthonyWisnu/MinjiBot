import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { clampMoneyCredit, percentOfBigInt } from "../../../utils/currency";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { BOUNTY_EXPIRE_REFUND_PERCENT } from "./raid.constants";
import type { BountyEntry } from "./raid.types";
import { buildDamageRankings } from "./raid.rules";
import { RaidState } from "./raidState";

export abstract class RaidExpiry extends RaidState {
  protected sweepBosses(groupJid: string, nowMs: number): boolean {
    let changed = false;
    const boss = this.activeBossByGroup.get(groupJid);
    if (boss && (boss.expiresAt <= nowMs || boss.currentHp <= 0)) {
      if (boss.currentHp > 0 && boss.damageByUser.size > 0) {
        this.pushBossHistory(groupJid, {
          bossId: boss.spec.id,
          bossName: boss.spec.name,
          maxHp: boss.spec.maxHp,
          remainingHp: boss.currentHp,
          outcome: "escaped",
          defeatedAt: nowMs,
          finisherJid: null,
          rankings: buildDamageRankings(boss.damageByUser),
        });
      }
      this.activeBossByGroup.delete(groupJid);
      changed = true;
    }
    const until = this.bossRespawnAtByGroup.get(groupJid);
    if (until !== undefined && until <= nowMs) {
      this.bossRespawnAtByGroup.delete(groupJid);
      changed = true;
    }
    return changed;
  }

  protected async sweepAndPersistBoss(groupJid: string, nowMs: number): Promise<void> {
    const before = this.snapshotBossState(groupJid);
    if (this.sweepBosses(groupJid, nowMs)) {
      await this.persistBossChange(groupJid, before);
    }
  }

  protected async sweepAndRefundExpiredBounties(groupJid: string, nowMs: number): Promise<void> {
    await this.db.$transaction(async (tx) => {
      await this.lockBountyStateInTx(tx, groupJid);
      await this.hydrateGroupBountyState(groupJid, tx, true);
      const board = this.bountiesByGroup.get(groupJid);
      if (!board || board.size === 0) return;

      const expiredEntries: BountyEntry[] = [];
      for (const entry of board.values()) {
        if (entry.expiresAt <= nowMs) {
          expiredEntries.push(entry);
        }
      }
      if (expiredEntries.length === 0) return;

      const refundsByUser = new Map<string, bigint>();
      for (const entry of expiredEntries) {
        const contributors =
          entry.contributors && Object.keys(entry.contributors).length > 0
            ? entry.contributors
            : entry.lastPosterJid
              ? { [entry.lastPosterJid]: entry.amount.toString() }
              : {};
        for (const [posterJid, rawAmount] of Object.entries(contributors)) {
          const contrib = /^\d+$/.test(rawAmount) ? BigInt(rawAmount) : 0n;
          const refund = percentOfBigInt(contrib, BOUNTY_EXPIRE_REFUND_PERCENT);
          if (posterJid.length > 0 && refund > 0n) {
            refundsByUser.set(posterJid, (refundsByUser.get(posterJid) ?? 0n) + refund);
          }
        }
      }

      if (refundsByUser.size > 0) {
        await lockMemberProfilesInTx(tx, groupJid, ...refundsByUser.keys());
        const correlationId = generateCorrelationId();
        for (const [posterJid, refundAmount] of refundsByUser.entries()) {
          const profile = await this.profileRepo.findOrCreate(groupJid, posterJid, tx);
          const credit = clampMoneyCredit(profile.moneyBalance, refundAmount);
          if (credit <= 0n) continue;
          const updated = await tx.groupMemberProfile.update({
            where: { id: profile.id },
            data: { moneyBalance: { increment: credit } },
          });
          await this.txRepo.create(
            {
              profileId: profile.id,
              groupJid,
              userJid: posterJid,
              asset: MemberTransactionAsset.MONEY,
              type: MemberTransactionType.RPG_EARN,
              amount: credit,
              balanceBefore: profile.moneyBalance,
              balanceAfter: updated.moneyBalance,
              correlationId,
              note: "bounty_expired_refund",
            },
            tx,
          );
        }
      }

      for (const entry of expiredEntries) {
        board.delete(entry.targetJid);
      }
      if (board.size === 0) {
        this.bountiesByGroup.delete(groupJid);
      }
      await this.persistGroupBountyState(groupJid, tx);
    });
  }

  protected sweepBounties(nowMs: number): boolean {
    let changed = false;
    for (const [gJid, board] of this.bountiesByGroup.entries()) {
      for (const [target, entry] of board.entries()) {
        if (entry.expiresAt <= nowMs) {
          board.delete(target);
          changed = true;
        }
      }
      if (board.size === 0) {
        this.bountiesByGroup.delete(gJid);
        changed = true;
      }
    }
    return changed;
  }
}
