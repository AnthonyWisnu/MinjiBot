import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { clampMoneyCredit, formatRemainingDuration, formatRupiah, minBigInt } from "../../../utils/currency";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { resolveEffectiveLevel } from "../../member/level.service";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { creditTreasuryInTx } from "../../rpg/autoWealthTax";
import { lockMemberProfilesInTx } from "../../rpg/economy/concurrencyLock.helper";
import { applyIncomePolicyInTx } from "../../rpg/economy/incomePolicy.service";
import { assertEligibleForP2pEconomy } from "../../rpg/economy/p2pSecurity.guard";
import { getRemainingCooldownMs, parseRpgState, serializeRpgState, withUpdatedCooldown } from "../../rpg/rpgState";
import type { CasinoDb, CasinoProfileStore, CasinoTxStore } from "./casino.ports";
import type { SuitChallenge } from "./casino.types";
import { getCasinoBetCap } from "./casinoBet.policy";
import { reserveCasinoXp } from "./casinoXp.policy";

export const SUIT_PVP_COOLDOWN_MS = 3 * 60 * 1000;

export interface SuitDeps {
  db: CasinoDb;
  profileRepo: CasinoProfileStore;
  txRepo: CasinoTxStore;
}

export async function escrowSuitChallenger(
  deps: SuitDeps,
  input: { groupJid: string; challengerJid: string; opponentJid: string; bet: bigint; nowMs: number },
): Promise<void> {
  const correlationId = generateCorrelationId();
  await deps.db.$transaction(async (tx) => {
    await lockMemberProfilesInTx(tx, input.groupJid, input.challengerJid, input.opponentJid);
    const pA = await deps.profileRepo.findOrCreate(input.groupJid, input.challengerJid, tx);
    const pB = await deps.profileRepo.findOrCreate(input.groupJid, input.opponentJid, tx);
    const sA = assertEligibleForP2pEconomy(pA, input.nowMs);
    const sB = assertEligibleForP2pEconomy(pB, input.nowMs);

    const cdA = getRemainingCooldownMs(sA, "suit_pvp", SUIT_PVP_COOLDOWN_MS, input.nowMs);
    if (cdA > 0) throw new AppUserError(`Tunggu ${formatRemainingDuration(cdA)} sebelum menantang Suit PvP lagi.`);
    const cdB = getRemainingCooldownMs(sB, "suit_pvp", SUIT_PVP_COOLDOWN_MS, input.nowMs);
    if (cdB > 0) throw new AppUserError(`Lawan masih cooldown Suit PvP (${formatRemainingDuration(cdB)}).`);

    if (
      input.bet > getCasinoBetCap(resolveEffectiveLevel(pA)) ||
      input.bet > getCasinoBetCap(resolveEffectiveLevel(pB))
    ) {
      throw new AppUserError("Taruhan melebihi batas maksimal level salah satu pemain.");
    }
    if (pA.moneyBalance < input.bet || pB.moneyBalance < input.bet) {
      throw new AppUserError(`Kedua pemain harus punya saldo minimal ${formatRupiah(input.bet)} untuk suit PvP.`);
    }

    if (tx.groupMemberProfile.updateMany) {
      const res = await tx.groupMemberProfile.updateMany({
        where: { id: pA.id, moneyBalance: { gte: input.bet } },
        data: { moneyBalance: { decrement: input.bet } },
      });
      if (res.count === 0) throw new AppUserError(`Dompetmu kurang untuk taruhan ${formatRupiah(input.bet)}.`);
    } else {
      await tx.groupMemberProfile.update({ where: { id: pA.id }, data: { moneyBalance: { decrement: input.bet } } });
    }
    await deps.txRepo.create({
      profileId: pA.id, groupJid: input.groupJid, userJid: input.challengerJid,
      asset: MemberTransactionAsset.MONEY, type: MemberTransactionType.DUEL_STAKE,
      amount: -input.bet, balanceBefore: pA.moneyBalance, balanceAfter: pA.moneyBalance - input.bet,
      correlationId, note: "suit_pvp_lock_challenger",
    }, tx);
  });
}

export async function escrowSuitOpponent(
  deps: SuitDeps,
  challenge: SuitChallenge,
  nowMs: number,
): Promise<void> {
  const correlationId = generateCorrelationId();
  await deps.db.$transaction(async (tx) => {
    await lockMemberProfilesInTx(tx, challenge.groupJid, challenge.opponentJid);
    const opp = await deps.profileRepo.findOrCreate(challenge.groupJid, challenge.opponentJid, tx);
    assertEligibleForP2pEconomy(opp, nowMs);
    if (opp.moneyBalance < challenge.bet) {
      throw new AppUserError(`Dompetmu kurang untuk taruhan ${formatRupiah(challenge.bet)}.`);
    }
    if (tx.groupMemberProfile.updateMany) {
      const res = await tx.groupMemberProfile.updateMany({
        where: { id: opp.id, moneyBalance: { gte: challenge.bet } },
        data: { moneyBalance: { decrement: challenge.bet } },
      });
      if (res.count === 0) throw new AppUserError(`Dompetmu kurang untuk taruhan ${formatRupiah(challenge.bet)}.`);
    } else {
      await tx.groupMemberProfile.update({ where: { id: opp.id }, data: { moneyBalance: { decrement: challenge.bet } } });
    }
    await deps.txRepo.create({
      profileId: opp.id, groupJid: challenge.groupJid, userJid: challenge.opponentJid,
      asset: MemberTransactionAsset.MONEY, type: MemberTransactionType.DUEL_STAKE,
      amount: -challenge.bet, balanceBefore: opp.moneyBalance, balanceAfter: opp.moneyBalance - challenge.bet,
      correlationId, note: "suit_pvp_lock_opponent",
    }, tx);
  });
}

export async function settleSuitDraw(
  deps: SuitDeps,
  challenge: SuitChallenge,
  nowMs: number,
): Promise<void> {
  const correlationId = generateCorrelationId();
  await deps.db.$transaction(async (tx) => {
    await lockMemberProfilesInTx(tx, challenge.groupJid, challenge.challengerJid, challenge.opponentJid);
    for (const pJid of [challenge.challengerJid, challenge.opponentJid]) {
      const prof = await deps.profileRepo.findOrCreate(challenge.groupJid, pJid, tx);
      const nextState = withUpdatedCooldown(parseRpgState(prof.rpgState), "suit_pvp", nowMs);
      const refund = clampMoneyCredit(prof.moneyBalance, challenge.bet);
      const upd = await tx.groupMemberProfile.update({
        where: { id: prof.id },
        data: { ...(refund > 0n ? { moneyBalance: { increment: refund } } : {}), rpgState: serializeRpgState(nextState) },
      });
      if (refund > 0n) {
        await deps.txRepo.create({
          profileId: prof.id, groupJid: challenge.groupJid, userJid: pJid,
          asset: MemberTransactionAsset.MONEY, type: MemberTransactionType.GAME_REWARD,
          amount: refund, balanceBefore: prof.moneyBalance, balanceAfter: upd.moneyBalance,
          correlationId, note: "suit_pvp_draw_refund",
        }, tx);
      }
    }
  });
}

export async function settleSuitWin(
  deps: SuitDeps,
  challenge: SuitChallenge,
  winnerJid: string,
  loserJid: string,
  nowMs: number,
): Promise<{ netWon: bigint; winnerXp: number }> {
  let winnerXp = applyGroupXpEvent(challenge.groupJid, 75, nowMs);
  const fee = challenge.bet / 20n;
  const netProfit = challenge.bet - fee;
  const winnerPayout = challenge.bet + netProfit;
  const correlationId = generateCorrelationId();

  const netWon = await deps.db.$transaction(async (tx) => {
    await lockMemberProfilesInTx(tx, challenge.groupJid, loserJid, winnerJid);
    const loser = await deps.profileRepo.findOrCreate(challenge.groupJid, loserJid, tx);
    const winner = await deps.profileRepo.findOrCreate(challenge.groupJid, winnerJid, tx);
    const loserCasinoXp = reserveCasinoXp(withUpdatedCooldown(parseRpgState(loser.rpgState), "suit_pvp", nowMs), applyGroupXpEvent(challenge.groupJid, 20, nowMs), nowMs);
    const winnerCasinoXp = reserveCasinoXp(withUpdatedCooldown(parseRpgState(winner.rpgState), "suit_pvp", nowMs), winnerXp, nowMs);
    winnerXp = winnerCasinoXp.xp;

    const credit = clampMoneyCredit(winner.moneyBalance, winnerPayout);
    const earnedProfit = minBigInt(netProfit, credit);
    await tx.groupMemberProfile.update({
      where: { id: loser.id },
      data: { experience: { increment: loserCasinoXp.xp }, rpgState: serializeRpgState(loserCasinoXp.nextState) },
    });
    const updW = await tx.groupMemberProfile.update({
      where: { id: winner.id },
      data: {
        ...(credit > 0n ? { moneyBalance: { increment: credit }, totalMoneyEarned: { increment: earnedProfit } } : {}),
        experience: { increment: winnerXp },
        rpgState: serializeRpgState(winnerCasinoXp.nextState),
      },
    });
    if (fee > 0n) await creditTreasuryInTx(tx, challenge.groupJid, fee);
    if (credit > 0n) {
      await deps.txRepo.create({
        profileId: winner.id, groupJid: challenge.groupJid, userJid: winnerJid, targetUserJid: loserJid,
        asset: MemberTransactionAsset.MONEY, type: MemberTransactionType.DUEL_WIN,
        amount: credit, balanceBefore: winner.moneyBalance, balanceAfter: updW.moneyBalance,
        correlationId, note: "suit_pvp_win",
      }, tx);
    }
    await applyIncomePolicyInTx({ tx, profile: updW, grossIncome: earnedProfit, correlationId, txRepo: deps.txRepo, now: new Date(nowMs) });
    return earnedProfit;
  });

  return { netWon, winnerXp };
}
