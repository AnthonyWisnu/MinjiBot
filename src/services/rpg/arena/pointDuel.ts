import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { formatRemainingDuration } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { reserveCasinoXp } from "../../game/casino/casinoXp.policy";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { generateCorrelationId, MAX_SAFE_ECONOMY_INT } from "../../member/memberEconomy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertEligibleForP2pEconomy } from "../economy/p2pSecurity.guard";
import { getRemainingCooldownMs, serializeRpgState, withUpdatedCooldown } from "../rpgState";
import {
  MAX_ACTIVE_GROUPS,
  POINT_DUEL_MAX_BET,
  POINT_DUEL_MIN_BET,
  POINT_DUEL_TTL_MS,
} from "./arena.constants";
import { evictOldestIfNeeded } from "./arena.rules";
import type { PendingPointDuel, PointDuelResolution } from "./arena.types";
import { ArenaRaces } from "./arenaRaces";

const POINT_DUEL_COOLDOWN_MS = 3 * 60 * 1000;

export abstract class PointDuel extends ArenaRaces {
  // ======================== 4. DUEL POIN & SABUNG PET ========================

  async createPointDuel(
    groupJid: string,
    challengerJid: string,
    opponentJid: string,
    betPoints: number,
    nowMs = Date.now(),
  ): Promise<PendingPointDuel> {
    this.sweepPointDuels(nowMs);
    const normA = normalizeUserJid(challengerJid);
    const normB = normalizeUserJid(opponentJid);
    if (!normA || !normB || normA === normB) {
      throw new AppUserError("Tidak bisa menantang duel poin diri sendiri!");
    }
    if (
      !Number.isInteger(betPoints) ||
      betPoints < POINT_DUEL_MIN_BET ||
      betPoints > POINT_DUEL_MAX_BET
    ) {
      throw new AppUserError(
        `Taruhan duel poin harus antara ${String(POINT_DUEL_MIN_BET)} sampai ${POINT_DUEL_MAX_BET.toLocaleString("id-ID")} Poin.`,
      );
    }

    const existing = this.pendingPointDuels.get(groupJid);
    if (existing && existing.expiresAt > nowMs) {
      throw new AppUserError(
        "Masih ada tantangan duel poin aktif di grup ini. Tunggu diterima atau ditolak dulu!",
      );
    }

    const [profA, profB] = await Promise.all([
      this.profileRepo.findOrCreate(groupJid, normA),
      this.profileRepo.findOrCreate(groupJid, normB),
    ]);
    const stateA = assertEligibleForP2pEconomy(profA, nowMs);
    const stateB = assertEligibleForP2pEconomy(profB, nowMs);
    const cdA = getRemainingCooldownMs(stateA, "duel_poin", POINT_DUEL_COOLDOWN_MS, nowMs);
    if (cdA > 0) throw new AppUserError(`Tunggu ${formatRemainingDuration(cdA)} sebelum duel poin lagi.`);
    const cdB = getRemainingCooldownMs(stateB, "duel_poin", POINT_DUEL_COOLDOWN_MS, nowMs);
    if (cdB > 0) throw new AppUserError(`Lawan masih cooldown duel poin (${formatRemainingDuration(cdB)}).`);
    if (profA.pointsBalance < betPoints) {
      throw new AppUserError(
        `Poinmu tidak cukup (${profA.pointsBalance.toLocaleString("id-ID")} < ${betPoints.toLocaleString("id-ID")} Poin).`,
      );
    }
    if (profB.pointsBalance < betPoints) {
      throw new AppUserError("Poin lawan tidak cukup untuk menerima taruhan ini.");
    }

    evictOldestIfNeeded(this.pendingPointDuels, MAX_ACTIVE_GROUPS);
    const pending: PendingPointDuel = {
      groupJid,
      challengerJid: normA,
      opponentJid: normB,
      betPoints,
      expiresAt: nowMs + POINT_DUEL_TTL_MS,
    };
    this.pendingPointDuels.set(groupJid, pending);
    return pending;
  }

  rejectPointDuel(groupJid: string, actorJid: string, nowMs = Date.now()): PendingPointDuel {
    this.sweepPointDuels(nowMs);
    const pending = this.pendingPointDuels.get(groupJid);
    if (!pending || pending.expiresAt <= nowMs) {
      this.pendingPointDuels.delete(groupJid);
      throw new AppUserError("Tidak ada tantangan duel poin yang sedang menunggu.");
    }
    const normActor = normalizeUserJid(actorJid);
    if (normActor !== pending.challengerJid && normActor !== pending.opponentJid) {
      throw new AppUserError("Hanya penantang atau lawan yang bisa membatalkan duel poin.");
    }
    this.pendingPointDuels.delete(groupJid);
    return pending;
  }

  async acceptPointDuel(
    groupJid: string,
    acceptorJid: string,
    nowMs = Date.now(),
  ): Promise<PointDuelResolution> {
    this.sweepPointDuels(nowMs);
    const pending = this.pendingPointDuels.get(groupJid);
    if (!pending || pending.expiresAt <= nowMs) {
      this.pendingPointDuels.delete(groupJid);
      throw new AppUserError("Tidak ada tantangan duel poin aktif atau waktu sudah habis.");
    }

    const normAcceptor = normalizeUserJid(acceptorJid);
    if (normAcceptor !== pending.opponentJid) {
      throw new AppUserError("Hanya member yang ditantang yang bisa menerima duel poin ini.");
    }

    this.pendingPointDuels.delete(groupJid);

    const challengerRoll = this.random.intBetween(1, 100);
    let opponentRoll = this.random.intBetween(1, 100);
    if (challengerRoll === opponentRoll) {
      opponentRoll = opponentRoll >= 100 ? 99 : opponentRoll + 1;
    }

    const challengerWon = challengerRoll > opponentRoll;
    const winnerJid = challengerWon ? pending.challengerJid : pending.opponentJid;
    const loserJid = challengerWon ? pending.opponentJid : pending.challengerJid;
    const bet = pending.betPoints;
    const feePoints = Math.max(1, Math.floor(bet * 0.05));
    const netWinPoints = Math.max(1, bet - feePoints);
    const rawWinnerXp = applyGroupXpEvent(groupJid, 24, nowMs);
    const rawLoserXp = applyGroupXpEvent(groupJid, 9, nowMs);
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, winnerJid, loserJid);
      const winner = await this.profileRepo.findOrCreate(groupJid, winnerJid, tx);
      const loser = await this.profileRepo.findOrCreate(groupJid, loserJid, tx);

      const winnerState0 = assertEligibleForP2pEconomy(winner, nowMs);
      const loserState0 = assertEligibleForP2pEconomy(loser, nowMs);
      const cdW = getRemainingCooldownMs(winnerState0, "duel_poin", POINT_DUEL_COOLDOWN_MS, nowMs);
      if (cdW > 0) throw new AppUserError(`Tunggu ${formatRemainingDuration(cdW)} sebelum duel poin lagi.`);
      const cdL = getRemainingCooldownMs(loserState0, "duel_poin", POINT_DUEL_COOLDOWN_MS, nowMs);
      if (cdL > 0) throw new AppUserError(`Lawan masih cooldown duel poin (${formatRemainingDuration(cdL)}).`);

      if (winner.pointsBalance < bet || loser.pointsBalance < bet) {
        throw new AppUserError("Saldo poin salah satu pemain sudah tidak cukup untuk duel.");
      }

      const winnerCasinoXp = reserveCasinoXp(withUpdatedCooldown(winnerState0, "duel_poin", nowMs), rawWinnerXp, nowMs);
      const loserCasinoXp = reserveCasinoXp(withUpdatedCooldown(loserState0, "duel_poin", nowMs), rawLoserXp, nowMs);
      const winnerXp = winnerCasinoXp.xp;
      const loserXp = loserCasinoXp.xp;

      const debitLoser = await tx.groupMemberProfile.updateMany({
        where: { id: loser.id, pointsBalance: { gte: bet } },
        data: {
          pointsBalance: { decrement: bet },
          experience: { increment: loserXp },
          rpgState: serializeRpgState(loserCasinoXp.nextState),
        },
      });
      if (debitLoser.count === 0) {
        throw new AppUserError("Transaksi bentrok dengan aksi lain, silakan ulangi sebentar lagi.");
      }

      const available =
        MAX_SAFE_ECONOMY_INT - Math.max(winner.pointsBalance, winner.totalPointsEarned);
      const safeCredit = Math.min(netWinPoints, Math.max(0, available));
      if (safeCredit !== netWinPoints) throw new AppUserError("Saldo poin pemenang sudah mencapai batas.");
      const creditWinner = await tx.groupMemberProfile.updateMany({
        where: { id: winner.id, pointsBalance: { gte: bet } },
        data: {
          pointsBalance: { increment: safeCredit },
          totalPointsEarned: { increment: safeCredit },
          experience: { increment: winnerXp },
          rpgState: serializeRpgState(winnerCasinoXp.nextState),
        },
      });
      if (creditWinner.count === 0) {
        throw new AppUserError("Saldo poin pemenang tidak memenuhi taruhan.");
      }

      const updatedWinner = await tx.groupMemberProfile.findUniqueOrThrow({
        where: { id: winner.id },
      });
      const updatedLoser = await tx.groupMemberProfile.findUniqueOrThrow({
        where: { id: loser.id },
      });

      await this.txRepo.create(
        {
          profileId: loser.id,
          groupJid,
          userJid: loserJid,
          targetUserJid: winnerJid,
          asset: MemberTransactionAsset.POINT,
          type: MemberTransactionType.DUEL_STAKE,
          amount: -bet,
          balanceBefore: loser.pointsBalance,
          balanceAfter: updatedLoser.pointsBalance,
          correlationId,
          note: "duelpoin_loss",
        },
        tx,
      );
      await this.txRepo.create(
        {
          profileId: winner.id,
          groupJid,
          userJid: winnerJid,
          targetUserJid: loserJid,
          asset: MemberTransactionAsset.POINT,
          type: MemberTransactionType.DUEL_WIN,
          amount: safeCredit,
          balanceBefore: winner.pointsBalance,
          balanceAfter: updatedWinner.pointsBalance,
          correlationId,
          note: "duelpoin_win",
        },
        tx,
      );

      return {
        challengerJid: pending.challengerJid,
        opponentJid: pending.opponentJid,
        winnerJid,
        loserJid,
        challengerRoll,
        opponentRoll,
        betPoints: netWinPoints,
        winnerPoints: updatedWinner.pointsBalance,
        loserPoints: updatedLoser.pointsBalance,
        winnerXp,
        loserXp,
      };
    });
  }

  private sweepPointDuels(nowMs: number): void {
    for (const [k, d] of this.pendingPointDuels.entries()) {
      if (d.expiresAt <= nowMs) {
        this.pendingPointDuels.delete(k);
      }
    }
  }
}
