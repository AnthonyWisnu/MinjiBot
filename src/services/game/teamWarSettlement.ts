import {
  MemberTransactionAsset,
  MemberTransactionType,
  type GroupMemberProfile,
  type TenantGroup,
} from "@prisma/client";
import { AppUserError } from "../../errors/appUserError";
import { clampMoneyCredit, formatRemainingDuration, formatRupiah, minBigInt, percentOfBigInt } from "../../utils/currency";
import { generateCorrelationId } from "../member/memberEconomy.service";
import { reserveCasinoXp } from "../game/casino/casinoXp.policy";
import { creditTreasuryInTx } from "../rpg/autoWealthTax";
import { WAR_SESSION_COOLDOWN_MS } from "../rpg/cooldownCatalog";
import { lockMemberProfilesInTx } from "../rpg/economy/concurrencyLock.helper";
import { applyIncomePolicyInTx } from "../rpg/economy/incomePolicy.service";
import { assertEligibleForP2pEconomy } from "../rpg/economy/p2pSecurity.guard";
import { getRemainingCooldownMs, parseRpgState, serializeRpgState, withUpdatedCooldown } from "../rpg/rpgState";
import type { TeamWarSession, WarFighter } from "./teamWar.service";

export interface WarProfileStore {
  findOrCreate(groupJid: string, userJid: string, tx?: unknown): Promise<GroupMemberProfile>;
}

export interface WarTxStore {
  create(
    data: {
      profileId: string;
      groupJid: string;
      userJid: string;
      asset: MemberTransactionAsset;
      type: MemberTransactionType;
      amount: number | bigint;
      balanceBefore?: number | bigint;
      balanceAfter?: number | bigint;
      correlationId?: string;
      note?: string;
    },
    tx?: unknown,
  ): Promise<unknown>;
}

export interface WarTx {
  groupMemberProfile: {
    update(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }): Promise<GroupMemberProfile>;
    updateMany?(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }): Promise<{ count: number }>;
  };
  tenantGroup?: {
    findUnique(args: { where: { groupJid: string } }): Promise<TenantGroup | null>;
    update(args: { where: { groupJid: string }; data: Record<string, unknown> }): Promise<TenantGroup>;
  };
}

export interface WarDb {
  $transaction<T>(fn: (tx: WarTx) => Promise<T>): Promise<T>;
}

interface SettlementInput {
  db: WarDb;
  profileRepo: WarProfileStore;
  txRepo: WarTxStore;
  session: TeamWarSession;
  winners: WarFighter[];
  losers: WarFighter[];
  winnerXpGained: number;
  loserXpGained: number;
  nowMs: number;
  maxVictoryBonus: bigint;
}

export async function escrowWarEntry(input: {
  db: WarDb;
  profileRepo: WarProfileStore;
  txRepo: WarTxStore;
  groupJid: string;
  userJid: string;
  betPerPlayer: bigint;
  nowMs: number;
}): Promise<{ swordLevel: number; armorLevel: number }> {
  const { db, profileRepo, txRepo, groupJid, userJid, betPerPlayer, nowMs } = input;
  const correlationId = generateCorrelationId();
  return db.$transaction(async (tx) => {
    await lockMemberProfilesInTx(tx, groupJid, userJid);
    const prof = await profileRepo.findOrCreate(groupJid, userJid, tx);
    const state = assertEligibleForP2pEconomy(prof, nowMs);
    const cdRem = getRemainingCooldownMs(state, "team_war", WAR_SESSION_COOLDOWN_MS, nowMs);
    if (cdRem > 0) {
      throw new AppUserError(
        `Pasukanmu masih pemulihan pasca perang! Tunggu *${formatRemainingDuration(cdRem)}* lagi.`,
      );
    }
    if (prof.moneyBalance < betPerPlayer) {
      throw new AppUserError(
        `Dompetmu kurang untuk taruhan ${formatRupiah(betPerPlayer)} (dompet: ${formatRupiah(prof.moneyBalance)}).`,
      );
    }
    if (tx.groupMemberProfile.updateMany) {
      const res = await tx.groupMemberProfile.updateMany({
        where: { id: prof.id, moneyBalance: { gte: betPerPlayer } },
        data: { moneyBalance: { decrement: betPerPlayer } },
      });
      if (res.count === 0) {
        throw new AppUserError(`Dompetmu kurang untuk taruhan ${formatRupiah(betPerPlayer)}.`);
      }
    } else {
      await tx.groupMemberProfile.update({
        where: { id: prof.id },
        data: { moneyBalance: { decrement: betPerPlayer } },
      });
    }
    await txRepo.create(
      {
        profileId: prof.id,
        groupJid,
        userJid,
        asset: MemberTransactionAsset.MONEY,
        type: MemberTransactionType.DUEL_STAKE,
        amount: -betPerPlayer,
        balanceBefore: prof.moneyBalance,
        balanceAfter: prof.moneyBalance - betPerPlayer,
        correlationId,
        note: "team_war_escrow",
      },
      tx,
    );
    return {
      swordLevel: state.tools.sword.level,
      armorLevel: state.tools.armor.level,
    };
  });
}

export async function refundWarEntries(input: {
  db: WarDb;
  profileRepo: WarProfileStore;
  txRepo: WarTxStore;
  session: TeamWarSession;
  note: string;
}): Promise<void> {
  const { db, profileRepo, txRepo, session, note } = input;
  if (session.fighters.length === 0 || session.betPerPlayer <= 0n) return;
  const correlationId = generateCorrelationId();
  await db.$transaction(async (tx) => {
    await lockMemberProfilesInTx(tx, session.groupJid, ...session.fighters.map(({ userJid }) => userJid));
    for (const fighter of session.fighters) {
      const prof = await profileRepo.findOrCreate(session.groupJid, fighter.userJid, tx);
      const refund = clampMoneyCredit(prof.moneyBalance, session.betPerPlayer);
      if (refund <= 0n) continue;
      const updated = await tx.groupMemberProfile.update({
        where: { id: prof.id },
        data: { moneyBalance: { increment: refund } },
      });
      await txRepo.create(
        {
          profileId: prof.id,
          groupJid: session.groupJid,
          userJid: fighter.userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.GAME_REWARD,
          amount: refund,
          balanceBefore: prof.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note,
        },
        tx,
      );
    }
  });
}

export async function settleTeamWar({
  db,
  profileRepo,
  txRepo,
  session,
  winners,
  losers,
  winnerXpGained,
  loserXpGained,
  nowMs,
  maxVictoryBonus,
}: SettlementInput): Promise<bigint> {
  const { groupJid } = session;
  return db.$transaction(async (tx) => {
    await lockMemberProfilesInTx(tx, groupJid, ...session.fighters.map(({ userJid }) => userJid));
    const correlationId = generateCorrelationId();
    const loserStakePool = session.betPerPlayer * BigInt(losers.length);
    const treasuryFee = percentOfBigInt(loserStakePool, 5);
    const netLoserPool = loserStakePool - treasuryFee;

    for (const loser of losers) {
      const prof = await profileRepo.findOrCreate(groupJid, loser.userJid, tx);
      const baseState = withUpdatedCooldown(parseRpgState(prof.rpgState), "team_war", nowMs);
      const xpRes = reserveCasinoXp(baseState, loserXpGained, nowMs);
      await tx.groupMemberProfile.update({
        where: { id: prof.id },
        data: {
          experience: { increment: xpRes.xp },
          rpgState: serializeRpgState(xpRes.nextState),
        },
      });
    }

    const potShare = winners.length > 0 ? netLoserPool / BigInt(winners.length) : 0n;
    const victoryBonus = minBigInt(maxVictoryBonus, session.betPerPlayer);
    const netProfitEach = potShare + victoryBonus;
    const totalPayoutEach = session.betPerPlayer + netProfitEach;

    if (treasuryFee > 0n) {
      await creditTreasuryInTx(tx, groupJid, treasuryFee);
    }

    for (const winner of winners) {
      const prof = await profileRepo.findOrCreate(groupJid, winner.userJid, tx);
      const baseState = withUpdatedCooldown(parseRpgState(prof.rpgState), "team_war", nowMs);
      const xpRes = reserveCasinoXp(baseState, winnerXpGained, nowMs);
      const credit = clampMoneyCredit(prof.moneyBalance, totalPayoutEach);
      const earnedProfit = minBigInt(netProfitEach, credit);
      const updated = await tx.groupMemberProfile.update({
        where: { id: prof.id },
        data: {
          moneyBalance: { increment: credit },
          totalMoneyEarned: { increment: earnedProfit },
          experience: { increment: xpRes.xp },
          rpgState: serializeRpgState(xpRes.nextState),
        },
      });

      await txRepo.create(
        {
          profileId: prof.id,
          groupJid,
          userJid: winner.userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.DUEL_WIN,
          amount: credit,
          balanceBefore: prof.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: "team_war_win",
        },
        tx,
      );
      await applyIncomePolicyInTx({
        tx,
        profile: updated,
        grossIncome: earnedProfit,
        correlationId,
        txRepo,
        now: new Date(nowMs),
      });
    }

    return netProfitEach;
  });
}
