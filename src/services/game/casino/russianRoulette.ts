import { applyIncomePolicyInTx } from "../../rpg/economy/incomePolicy.service";
import { lockMemberProfilesInTx } from "../../rpg/economy/concurrencyLock.helper";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { clampMoneyCredit, formatRemainingDuration, formatRupiah, minBigInt } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { reserveCasinoXp } from "./casinoXp.policy";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { RUSSIAN_ROULETTE_COOLDOWN_MS } from "../../rpg/cooldownCatalog";
import {
  getRemainingCooldownMs,
  parseRpgState,
  serializeRpgState,
  withUgdUntil,
  withUpdatedCooldown,
} from "../../rpg/rpgState";
import { RUSSIAN_SURVIVE_REWARD, RUSSIAN_HIT_PENALTY, RUSSIAN_UGD_MS } from "./casino.constants";
import { Suit } from "./suit";

export abstract class RussianRoulette extends Suit {
  async playRussianRoulette(
    groupJid: string,
    userJid: string,
    nowMs = Date.now(),
  ): Promise<string> {
    const normUser = normalizeUserJid(userJid);
    const chamber = this.random.intBetween(1, 6);
    const hitBullet = chamber === 1;
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, normUser);
      const prof = await this.profileRepo.findOrCreate(groupJid, normUser, tx);
      const state = parseRpgState(prof.rpgState);
      if (state.ugdUntil > nowMs) {
        const remMin = Math.ceil((state.ugdUntil - nowMs) / 60_000);
        throw new AppUserError(`Kamu masih dirawat di UGD (${String(remMin)} menit lagi)! Istirahat dulu.`);
      }

      const cdRem = getRemainingCooldownMs(state, "russian", RUSSIAN_ROULETTE_COOLDOWN_MS, nowMs);
      if (cdRem > 0) {
        throw new AppUserError(
          `Revolver masih panas! Bisa .russian lagi dalam *${formatRemainingDuration(cdRem)}*.`,
        );
      }

      const totalLiquid = prof.moneyBalance + prof.bankBalance;
      if (totalLiquid < RUSSIAN_HIT_PENALTY) {
        throw new AppUserError(
          `Total saldo dompet + bank minimal ${formatRupiah(RUSSIAN_HIT_PENALTY)} untuk biaya jaminan UGD .russian!`,
        );
      }

      const stateWithCd = withUpdatedCooldown(state, "russian", nowMs);

      if (hitBullet) {
        const walletDebit = minBigInt(prof.moneyBalance, RUSSIAN_HIT_PENALTY);
        const bankDebit = minBigInt(prof.bankBalance, RUSSIAN_HIT_PENALTY - walletDebit);
        const totalPenalty = walletDebit + bankDebit;
        const nextState = withUgdUntil(stateWithCd, nowMs + RUSSIAN_UGD_MS);
        const updated = await tx.groupMemberProfile.update({
          where: { id: prof.id },
          data: {
            ...(walletDebit > 0n ? { moneyBalance: { decrement: walletDebit } } : {}),
            ...(bankDebit > 0n ? { bankBalance: { decrement: bankDebit } } : {}),
            rpgState: serializeRpgState(nextState),
          },
        });
        if (walletDebit > 0n) {
          await this.txRepo.create(
            {
              profileId: prof.id,
              groupJid,
              userJid: normUser,
              asset: MemberTransactionAsset.MONEY,
              type: MemberTransactionType.RPG_LOSS,
              amount: -walletDebit,
              balanceBefore: prof.moneyBalance,
              balanceAfter: updated.moneyBalance,
              correlationId,
              note: "russian_roulette_hit",
            },
            tx,
          );
        }
        if (bankDebit > 0n) {
          await this.txRepo.create(
            {
              profileId: prof.id,
              groupJid,
              userJid: normUser,
              asset: MemberTransactionAsset.BANK,
              type: MemberTransactionType.RPG_LOSS,
              amount: -bankDebit,
              balanceBefore: prof.bankBalance,
              balanceAfter: updated.bankBalance,
              correlationId,
              note: "russian_roulette_hit_bank",
            },
            tx,
          );
        }

        return [
          "*── [ RUSSIAN ROULETTE: DOR!! ] ──*",
          "Peluru tepat di kamar #1! Kamu langsung dilarikan ke *UGD selama 5 menit*.",
          `Biaya UGD : -${formatRupiah(totalPenalty)}${bankDebit > 0n ? ` (Dompet ${formatRupiah(walletDebit)} + Bank ${formatRupiah(bankDebit)})` : ""}`,
          `Dompet    : ${formatRupiah(updated.moneyBalance)} | Bank: ${formatRupiah(updated.bankBalance)}`,
        ].join("\n");
      }

      const credit = clampMoneyCredit(prof.moneyBalance, RUSSIAN_SURVIVE_REWARD);
      const casinoXp = reserveCasinoXp(stateWithCd, applyGroupXpEvent(groupJid, 80, nowMs), nowMs);
      const surviveXp = casinoXp.xp;
      const updated = await tx.groupMemberProfile.update({
        where: { id: prof.id },
        data: {
          moneyBalance: { increment: credit },
          totalMoneyEarned: { increment: credit },
          experience: { increment: surviveXp },
          rpgState: serializeRpgState(casinoXp.nextState),
        },
      });
      await this.txRepo.create(
        {
          profileId: prof.id,
          groupJid,
          userJid: normUser,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.GAME_REWARD,
          amount: credit,
          balanceBefore: prof.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: "russian_roulette_survive",
        },
        tx,
      );

      const settledProfile = await applyIncomePolicyInTx({
        tx, profile: updated, grossIncome: credit, correlationId: correlationId,
        txRepo: this.txRepo, now: new Date(nowMs),
      });
      return [
        "*── [ RUSSIAN ROULETTE: KLIK... SELAMAT! ] ──*",
        `Kamar #${String(chamber)} kosong! Nyalimu berbuah manis!`,
        `Hadiah : *+${formatRupiah(credit)}* (+${String(surviveXp)} XP)`,
        `Dompet : ${formatRupiah(settledProfile.moneyBalance)}`,
      ].join("\n");
    });
  }
}
