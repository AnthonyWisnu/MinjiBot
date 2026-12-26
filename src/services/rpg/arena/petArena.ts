import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { clampMoneyCredit, formatRemainingDuration, formatRupiah, percentOfBigInt } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { reserveCasinoXp } from "../../game/casino/casinoXp.policy";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { resolveEffectiveLevel } from "../../member/level.service";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { creditTreasuryInTx } from "../autoWealthTax";
import { PET_ARENA_COOLDOWN_MS } from "../cooldownCatalog";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { applyIncomePolicyInTx } from "../economy/incomePolicy.service";
import { assertEligibleForP2pEconomy } from "../economy/p2pSecurity.guard";
import { applyPetExpGain, getPetDisplayName, PET_TIER_WEIGHT } from "../rpgCatalog";
import {
  calculateFeaturedPetPower,
  getRemainingCooldownMs,
  MAX_PET_LEVEL,
  serializeRpgState,
  withPetState,
  withUpdatedCooldown,
} from "../rpgState";
import { PET_ARENA_MAX_BET, PET_ARENA_MIN_BET } from "./arena.constants";
import { getStrongestPet } from "./arena.rules";
import { assertPetArenaFairPlay, withRecordedPetArenaPair } from "./petArenaSecurity.helper";
import type { PetArenaResult } from "./arena.types";
import { PetChallenges } from "./petChallenges";

export abstract class PetArena extends PetChallenges {
  async fightPetArena(
    groupJid: string,
    challengerJid: string,
    opponentJid: string,
    bet: bigint,
    nowMs = Date.now(),
  ): Promise<PetArenaResult> {
    const normA = normalizeUserJid(challengerJid);
    const normB = normalizeUserJid(opponentJid);
    if (!normA || !normB || normA === normB) {
      throw new AppUserError("Tidak bisa sabung pet melawan diri sendiri!");
    }
    if (bet < PET_ARENA_MIN_BET || bet > PET_ARENA_MAX_BET) {
      throw new AppUserError(
        `Taruhan sabung pet antara ${formatRupiah(PET_ARENA_MIN_BET)} sampai ${formatRupiah(PET_ARENA_MAX_BET)}.`,
      );
    }

    const rollA = this.random.intBetween(10, 45);
    const rollB = this.random.intBetween(10, 45);
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, normA, normB);
      const profA = await this.profileRepo.findOrCreate(groupJid, normA, tx);
      const profB = await this.profileRepo.findOrCreate(groupJid, normB, tx);

      const stateA = assertEligibleForP2pEconomy(profA, nowMs);
      const stateB = assertEligibleForP2pEconomy(profB, nowMs);

      const cdRem = Math.max(
        getRemainingCooldownMs(stateA, "sabungpet", PET_ARENA_COOLDOWN_MS, nowMs),
        getRemainingCooldownMs(stateB, "sabungpet", PET_ARENA_COOLDOWN_MS, nowMs),
      );
      if (cdRem > 0) {
        throw new AppUserError(
          `Pet kamu sedang istirahat! Bisa *.sabungpet* lagi dalam *${formatRemainingDuration(cdRem)}*.`,
        );
      }

      const petA = getStrongestPet(stateA);
      if (!petA) {
        throw new AppUserError(
          "Kamu belum punya Pet! Dapatkan dulu lewat *.open* peti atau kalahkan *.fightkucing*.",
        );
      }
      const petB = getStrongestPet(stateB);
      if (!petB) {
        throw new AppUserError(
          "Lawan belum memiliki Pet di kandangnya (.kandang). Cari penantang lain!",
        );
      }

      if (profA.moneyBalance < bet) {
        throw new AppUserError(
          `Dompetmu kurang untuk taruhan ${formatRupiah(bet)} (dompet: ${formatRupiah(profA.moneyBalance)}).`,
        );
      }
      if (profB.moneyBalance < bet) {
        throw new AppUserError("Dompet lawan belum cukup untuk taruhan sabung pet ini.");
      }

      // Total Power Sabung Pet yang adil & transparan:
      // Base Power (Level + Stage Evolusi) + Bonus Tier Species + Roll Arena (10..45)
      // (EXP pet yang sedang berjalan tidak lagi memberi power tersembunyi agar Lv lebih tinggi tidak kalah aneh)
      const basePowerA = calculateFeaturedPetPower(petA.level, petA.stage);
      const tierBonusA = PET_TIER_WEIGHT[petA.id] * 25;
      const basePowerB = calculateFeaturedPetPower(petB.level, petB.stage);
      const tierBonusB = PET_TIER_WEIGHT[petB.id] * 25;

      const { samePairCountToday } = assertPetArenaFairPlay({
        stateA,
        stateB,
        jidA: normA,
        jidB: normB,
        effectiveLevelA: resolveEffectiveLevel({ level: profA.level, experience: profA.experience }),
        effectiveLevelB: resolveEffectiveLevel({ level: profB.level, experience: profB.experience }),
        powerA: basePowerA + tierBonusA,
        powerB: basePowerB + tierBonusB,
        bet,
        nowMs,
      });

      const powerA = basePowerA + tierBonusA + rollA;
      let effectiveRollB = rollB;
      let powerB = basePowerB + tierBonusB + effectiveRollB;
      if (powerA === powerB) {
        effectiveRollB += 1;
        powerB += 1;
      }

      const aWon = powerA > powerB;
      const winnerProf = aWon ? profA : profB;
      const loserProf = aWon ? profB : profA;
      const winnerJid = aWon ? normA : normB;
      const loserJid = aWon ? normB : normA;
      const winnerStateBase = aWon ? stateA : stateB;
      const loserStateBase = aWon ? stateB : stateA;
      const winnerPet = aWon ? petA : petB;
      const loserPet = aWon ? petB : petA;

      const isFirstMatchTodayForPair = samePairCountToday === 0;
      const winPetExpGain = isFirstMatchTodayForPair ? 90 + winnerPet.stage * 20 : 0;
      // Pihak kalah tidak diberi Pet EXP gratis untuk mencegah ternak level pet via akun tumbal
      const losePetExpGain = 0;

      // Update winner pet EXP & auto level-up (hingga MAX_PET_LEVEL = 50)
      const winGain = applyPetExpGain(winnerPet.level, winnerPet.exp, winPetExpGain, MAX_PET_LEVEL);
      const newWinLevel = winGain.level;
      const newWinExp = winGain.exp;
      const winnerPetLeveledUp = newWinLevel > winnerPet.level;

      let nextWinnerState = withPetState(winnerStateBase, winnerPet.id, {
        level: newWinLevel,
        exp: newWinExp,
        hunger: Math.max(10, winnerStateBase.pets[winnerPet.id].hunger - 10),
        stage: winnerPet.stage,
      });
      const loseGain = applyPetExpGain(loserPet.level, loserPet.exp, losePetExpGain, MAX_PET_LEVEL);
      let nextLoserState = withPetState(loserStateBase, loserPet.id, {
        level: loseGain.level,
        exp: loseGain.exp,
        hunger: Math.max(10, loserStateBase.pets[loserPet.id].hunger - 15),
        stage: loserPet.stage,
      });

      nextWinnerState = withUpdatedCooldown(nextWinnerState, "sabungpet", nowMs);
      nextLoserState = withUpdatedCooldown(nextLoserState, "sabungpet", nowMs);

      const pairRecorded = withRecordedPetArenaPair(
        nextWinnerState,
        nextLoserState,
        winnerJid,
        loserJid,
        bet,
        nowMs,
      );
      nextWinnerState = pairRecorded.winnerState;
      nextLoserState = pairRecorded.loserState;

      const rawWinnerXp = isFirstMatchTodayForPair ? applyGroupXpEvent(groupJid, 30, nowMs) : 0;
      const rawLoserXp = isFirstMatchTodayForPair ? applyGroupXpEvent(groupJid, 12, nowMs) : 0;
      const winnerCasinoXp = reserveCasinoXp(nextWinnerState, rawWinnerXp, nowMs);
      const loserCasinoXp = reserveCasinoXp(nextLoserState, rawLoserXp, nowMs);
      const winnerPlayerXp = winnerCasinoXp.xp;
      const loserPlayerXp = loserCasinoXp.xp;
      nextWinnerState = winnerCasinoXp.nextState;
      nextLoserState = loserCasinoXp.nextState;

      const debitLoser = await tx.groupMemberProfile.updateMany({
        where: { id: loserProf.id, moneyBalance: { gte: bet } },
        data: {
          moneyBalance: { decrement: bet },
          experience: { increment: loserPlayerXp },
          rpgState: serializeRpgState(nextLoserState),
        },
      });
      if (debitLoser.count === 0) {
        throw new AppUserError("Transaksi bentrok dengan aksi lain, silakan ulangi sebentar lagi.");
      }

      const fee = percentOfBigInt(bet, 5);
      const netWin = bet - fee;
      const credit = clampMoneyCredit(winnerProf.moneyBalance, netWin);
      const updatedWinner = await tx.groupMemberProfile.update({
        where: { id: winnerProf.id },
        data: {
          moneyBalance: { increment: credit },
          totalMoneyEarned: { increment: credit },
          experience: { increment: winnerPlayerXp },
          rpgState: serializeRpgState(nextWinnerState),
        },
      });
      if (fee > 0n) await creditTreasuryInTx(tx, groupJid, fee);
      const updatedLoser = await tx.groupMemberProfile.findUniqueOrThrow({
        where: { id: loserProf.id },
      });

      await this.txRepo.create(
        {
          profileId: loserProf.id,
          groupJid,
          userJid: loserProf.userJid,
          targetUserJid: winnerProf.userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.DUEL_STAKE,
          amount: -bet,
          balanceBefore: loserProf.moneyBalance,
          balanceAfter: updatedLoser.moneyBalance,
          correlationId,
          note: "sabungpet_loss",
        },
        tx,
      );
      await this.txRepo.create(
        {
          profileId: winnerProf.id,
          groupJid,
          userJid: winnerProf.userJid,
          targetUserJid: loserProf.userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.DUEL_WIN,
          amount: credit,
          balanceBefore: winnerProf.moneyBalance,
          balanceAfter: updatedWinner.moneyBalance,
          correlationId,
          note: "sabungpet_win",
        },
        tx,
      );

      const settledWinner = await applyIncomePolicyInTx({
        tx,
        profile: updatedWinner,
        grossIncome: credit,
        correlationId,
        txRepo: this.txRepo,
        now: new Date(nowMs),
      });
      return {
        challengerJid: normA,
        opponentJid: normB,
        challengerPet: {
          id: petA.id,
          label: getPetDisplayName(petA.id, petA.stage),
          level: petA.level,
          stage: petA.stage,
          basePower: basePowerA,
          tierBonus: tierBonusA,
          roll: rollA,
          power: powerA,
        },
        opponentPet: {
          id: petB.id,
          label: getPetDisplayName(petB.id, petB.stage),
          level: petB.level,
          stage: petB.stage,
          basePower: basePowerB,
          tierBonus: tierBonusB,
          roll: effectiveRollB,
          power: powerB,
        },
        winnerJid: winnerProf.userJid,
        loserJid: loserProf.userJid,
        bet,
        winnerXpGained: winnerPlayerXp,
        winnerPetExpGained: winPetExpGain,
        winnerPetLeveledUp,
        winnerPetNewLevel: newWinLevel,
        winnerMoney: settledWinner.moneyBalance,
        loserMoney: updatedLoser.moneyBalance,
      };
    });
  }
}
