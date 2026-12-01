import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { clampMoneyCredit, formatRemainingDuration, formatRupiah, minBigInt } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { creditTreasuryInTx } from "../../rpg/autoWealthTax";
import { lockMemberProfilesInTx } from "../../rpg/economy/concurrencyLock.helper";
import { applyIncomePolicyInTx } from "../../rpg/economy/incomePolicy.service";
import { assertEligibleForP2pEconomy } from "../../rpg/economy/p2pSecurity.guard";
import { getRemainingCooldownMs, parseRpgState, serializeRpgState, withUpdatedCooldown } from "../../rpg/rpgState";
import { SESSION_TTL_MS } from "./casino.constants";
import type { SuitChallenge, SuitChoice } from "./casino.types";
import { getCasinoBetCap } from "./casinoBet.policy";
import { evaluateSuitWinner } from "./casinoRules";
import { reserveCasinoXp } from "./casinoXp.policy";
import { TableGames } from "./tableGames";

const SUIT_PVP_COOLDOWN_MS = 3 * 60 * 1000;

export abstract class Suit extends TableGames {
  async playSuitVsBot(
    groupJid: string,
    userJid: string,
    choice: SuitChoice,
    bet: bigint,
  ): Promise<string> {
    this.validateBet(bet);
    const opts: readonly SuitChoice[] = ["batu", "gunting", "kertas"];
    const botChoice = opts[this.random.intBetween(0, 2)] ?? "batu";
    const verdict = evaluateSuitWinner(choice, botChoice);
    const netDelta = verdict === "a" ? bet : verdict === "b" ? -bet : 0n;

    const { newBalance, xpCredited, deltaApplied } = await this.settleMoneyDelta({
      groupJid,
      userJid,
      bet,
      netDelta,
      xp: verdict === "a" ? 45 : 15,
      note: "suit_vs_bot",
    });

    return [
      "*── [ SUIT VS MINJI ] ──*",
      `Kamu  : *${choice.toUpperCase()}*`,
      `Minji : *${botChoice.toUpperCase()}*`,
      verdict === "a"
        ? `Menang: *+${formatRupiah(deltaApplied)}* (+${String(xpCredited)} XP)`
        : verdict === "b"
          ? `Kalah : *-${formatRupiah(bet)}*`
          : `Hasil : Seri, biaya meja ${formatRupiah(-deltaApplied)}.`,
      "Biaya meja: 5% dari taruhan.",
      `Dompet: ${formatRupiah(newBalance)}`,
    ].join("\n");
  }

  async createSuitPvp(
    groupJid: string,
    challengerJid: string,
    opponentJid: string,
    bet: bigint,
    nowMs = Date.now(),
  ): Promise<SuitChallenge> {
    await this.sweepAndRefund(nowMs);
    this.validateBet(bet);
    const normA = normalizeUserJid(challengerJid);
    const normB = normalizeUserJid(opponentJid);
    if (normA === normB) {
      throw new AppUserError(
        "Tidak bisa suit melawan diri sendiri! Untuk lawan bot: *.suit batu 1000000*.",
      );
    }
    const existing = this.suitChallenges.get(groupJid);
    if (existing && existing.expiresAt > nowMs) {
      throw new AppUserError("Masih ada tantangan Suit PvP aktif di grup ini! Selesaikan dulu.");
    }

    const correlationId = generateCorrelationId();
    await this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, normA, normB);
      const pA = await this.profileRepo.findOrCreate(groupJid, normA, tx);
      const pB = await this.profileRepo.findOrCreate(groupJid, normB, tx);
      const sA = assertEligibleForP2pEconomy(pA, nowMs);
      const sB = assertEligibleForP2pEconomy(pB, nowMs);

      const cdA = getRemainingCooldownMs(sA, "suit_pvp", SUIT_PVP_COOLDOWN_MS, nowMs);
      if (cdA > 0) throw new AppUserError(`Tunggu ${formatRemainingDuration(cdA)} sebelum menantang Suit PvP lagi.`);
      const cdB = getRemainingCooldownMs(sB, "suit_pvp", SUIT_PVP_COOLDOWN_MS, nowMs);
      if (cdB > 0) throw new AppUserError(`Lawan masih cooldown Suit PvP (${formatRemainingDuration(cdB)}).`);

      if (bet > getCasinoBetCap(pA.level) || bet > getCasinoBetCap(pB.level)) {
        throw new AppUserError("Taruhan melebihi batas maksimal level salah satu pemain.");
      }
      if (pA.moneyBalance < bet || pB.moneyBalance < bet) {
        throw new AppUserError(
          `Kedua pemain harus punya saldo minimal ${formatRupiah(bet)} untuk suit PvP.`,
        );
      }

      if (tx.groupMemberProfile.updateMany) {
        const res = await tx.groupMemberProfile.updateMany({
          where: { id: pA.id, moneyBalance: { gte: bet } },
          data: { moneyBalance: { decrement: bet } },
        });
        if (res.count === 0) throw new AppUserError(`Dompetmu kurang untuk taruhan ${formatRupiah(bet)}.`);
      } else {
        await tx.groupMemberProfile.update({
          where: { id: pA.id },
          data: { moneyBalance: { decrement: bet } },
        });
      }
      await this.txRepo.create(
        {
          profileId: pA.id,
          groupJid,
          userJid: normA,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.DUEL_STAKE,
          amount: -bet,
          balanceBefore: pA.moneyBalance,
          balanceAfter: pA.moneyBalance - bet,
          correlationId,
          note: "suit_pvp_lock_challenger",
        },
        tx,
      );
    });

    const challenge: SuitChallenge = {
      groupJid,
      challengerJid: normA,
      opponentJid: normB,
      bet,
      choices: new Map(),
      challengerEscrowed: true,
      opponentEscrowed: false,
      expiresAt: nowMs + SESSION_TTL_MS,
    };
    this.suitChallenges.set(groupJid, challenge);
    return challenge;
  }

  async submitSuitPvpChoice(
    candidateJids: readonly string[],
    choice: SuitChoice,
    nowMs = Date.now(),
  ): Promise<{
    dmReply: string;
    groupBroadcast: { groupJid: string; text: string; mentions: string[] } | null;
  }> {
    await this.sweepAndRefund(nowMs);
    const normSet = new Set(candidateJids.map((j) => normalizeUserJid(j)).filter(Boolean));
    let matched: { challenge: SuitChallenge; playerJid: string } | null = null;
    for (const ch of this.suitChallenges.values()) {
      if (normSet.has(ch.challengerJid)) {
        matched = { challenge: ch, playerJid: ch.challengerJid };
        break;
      }
      if (normSet.has(ch.opponentJid)) {
        matched = { challenge: ch, playerJid: ch.opponentJid };
        break;
      }
    }

    if (!matched) {
      throw new AppUserError("Kamu tidak sedang punya tantangan Suit PvP aktif.");
    }

    const { challenge, playerJid } = matched;
    if (playerJid === challenge.opponentJid && !challenge.opponentEscrowed) {
      const correlationId = generateCorrelationId();
      await this.db.$transaction(async (tx) => {
        await lockMemberProfilesInTx(tx, challenge.groupJid, challenge.opponentJid);
        const opp = await this.profileRepo.findOrCreate(challenge.groupJid, challenge.opponentJid, tx);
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
          await tx.groupMemberProfile.update({
            where: { id: opp.id },
            data: { moneyBalance: { decrement: challenge.bet } },
          });
        }
        await this.txRepo.create(
          {
            profileId: opp.id,
            groupJid: challenge.groupJid,
            userJid: challenge.opponentJid,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.DUEL_STAKE,
            amount: -challenge.bet,
            balanceBefore: opp.moneyBalance,
            balanceAfter: opp.moneyBalance - challenge.bet,
            correlationId,
            note: "suit_pvp_lock_opponent",
          },
          tx,
        );
      });
      challenge.opponentEscrowed = true;
    }

    challenge.choices.set(playerJid, choice);
    const choiceA = challenge.choices.get(challenge.challengerJid);
    const choiceB = challenge.choices.get(challenge.opponentJid);
    if (!choiceA || !choiceB) {
      return {
        dmReply: `Pilihanmu (*${choice.toUpperCase()}*) terkunci! Menunggu lawan memilih lewat DM bot.`,
        groupBroadcast: null,
      };
    }

    const verdict = evaluateSuitWinner(choiceA, choiceB);
    const tagA = `@${challenge.challengerJid.split("@")[0] ?? challenge.challengerJid}`;
    const tagB = `@${challenge.opponentJid.split("@")[0] ?? challenge.opponentJid}`;
    const correlationId = generateCorrelationId();

    if (verdict === "draw") {
      await this.db.$transaction(async (tx) => {
        await lockMemberProfilesInTx(tx, challenge.groupJid, challenge.challengerJid, challenge.opponentJid);
        for (const pJid of [challenge.challengerJid, challenge.opponentJid]) {
          const prof = await this.profileRepo.findOrCreate(challenge.groupJid, pJid, tx);
          const nextState = withUpdatedCooldown(parseRpgState(prof.rpgState), "suit_pvp", nowMs);
          const refund = clampMoneyCredit(prof.moneyBalance, challenge.bet);
          const upd = await tx.groupMemberProfile.update({
            where: { id: prof.id },
            data: {
              ...(refund > 0n ? { moneyBalance: { increment: refund } } : {}),
              rpgState: serializeRpgState(nextState),
            },
          });
          if (refund > 0n) {
            await this.txRepo.create({
              profileId: prof.id,
              groupJid: challenge.groupJid,
              userJid: pJid,
              asset: MemberTransactionAsset.MONEY,
              type: MemberTransactionType.GAME_REWARD,
              amount: refund,
              balanceBefore: prof.moneyBalance,
              balanceAfter: upd.moneyBalance,
              correlationId,
              note: "suit_pvp_draw_refund",
            }, tx);
          }
        }
      });
      this.suitChallenges.delete(challenge.groupJid);
      return {
        dmReply: "Kedua pemain sudah memilih! Hasil diumumkan di grup.",
        groupBroadcast: {
          groupJid: challenge.groupJid,
          mentions: [challenge.challengerJid, challenge.opponentJid],
          text: [
            "*── [ HASIL SUIT PVP: SERI! ] ──*",
            `${tagA} (${choiceA.toUpperCase()}) vs ${tagB} (${choiceB.toUpperCase()})`,
            "Hasil seri! Taruhan masing-masing dikembalikan utuh.",
          ].join("\n"),
        },
      };
    }

    const winnerJid = verdict === "a" ? challenge.challengerJid : challenge.opponentJid;
    const loserJid = verdict === "a" ? challenge.opponentJid : challenge.challengerJid;
    let winnerXp = applyGroupXpEvent(challenge.groupJid, 75, nowMs);
    let loserXp = applyGroupXpEvent(challenge.groupJid, 20, nowMs);
    const fee = challenge.bet / 20n;
    const netProfit = challenge.bet - fee;
    const winnerPayout = challenge.bet + netProfit;

    const netWon = await this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, challenge.groupJid, loserJid, winnerJid);
      const loser = await this.profileRepo.findOrCreate(challenge.groupJid, loserJid, tx);
      const winner = await this.profileRepo.findOrCreate(challenge.groupJid, winnerJid, tx);
      const loserCd = withUpdatedCooldown(parseRpgState(loser.rpgState), "suit_pvp", nowMs);
      const winnerCd = withUpdatedCooldown(parseRpgState(winner.rpgState), "suit_pvp", nowMs);
      const loserCasinoXp = reserveCasinoXp(loserCd, loserXp, nowMs);
      const winnerCasinoXp = reserveCasinoXp(winnerCd, winnerXp, nowMs);
      loserXp = loserCasinoXp.xp;
      winnerXp = winnerCasinoXp.xp;

      const credit = clampMoneyCredit(winner.moneyBalance, winnerPayout);
      const earnedProfit = minBigInt(netProfit, credit);

      await tx.groupMemberProfile.update({
        where: { id: loser.id },
        data: {
          experience: { increment: loserXp },
          rpgState: serializeRpgState(loserCasinoXp.nextState),
        },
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
        await this.txRepo.create({
          profileId: winner.id,
          groupJid: challenge.groupJid,
          userJid: winnerJid,
          targetUserJid: loserJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.DUEL_WIN,
          amount: credit,
          balanceBefore: winner.moneyBalance,
          balanceAfter: updW.moneyBalance,
          correlationId,
          note: "suit_pvp_win",
        }, tx);
      }
      await applyIncomePolicyInTx({
        tx, profile: updW, grossIncome: earnedProfit, correlationId, txRepo: this.txRepo, now: new Date(nowMs),
      });
      return earnedProfit;
    });

    this.suitChallenges.delete(challenge.groupJid);
    const tagWinner = `@${winnerJid.split("@")[0] ?? winnerJid}`;
    return {
      dmReply: "Pertandingan Suit selesai! Cek hasil di grup.",
      groupBroadcast: {
        groupJid: challenge.groupJid,
        mentions: [challenge.challengerJid, challenge.opponentJid],
        text: [
          "*── [ HASIL SUIT PVP ] ──*",
          `${tagA} (${choiceA.toUpperCase()}) vs ${tagB} (${choiceB.toUpperCase()})`,
          `Pemenang : ${tagWinner} (+${formatRupiah(netWon)} bersih, pajak kas 5%, +${String(winnerXp)} XP!)`,
        ].join("\n"),
      },
    };
  }
}
