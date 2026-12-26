import { applyIncomePolicyInTx } from "../../rpg/economy/incomePolicy.service";
import { lockMemberProfilesInTx } from "../../rpg/economy/concurrencyLock.helper";
import { assertPlayerFree } from "../../rpg/economy/playerStatus.guard";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { clampMoneyCredit, formatRemainingDuration, formatRupiah, minBigInt } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { uiBoldField, uiField, uiHeader } from "../../../utils/mobileUi";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { reserveCasinoXp } from "./casinoXp.policy";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { creditTreasuryInTx } from "../../rpg/autoWealthTax";
import { RUSSIAN_ROULETTE_COOLDOWN_MS } from "../../rpg/cooldownCatalog";
import {
  getRemainingCooldownMs,
  isInsuranceActive,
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
      assertPlayerFree(state, nowMs, "bermain Russian Roulette");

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
        if (isInsuranceActive(state, "bpjs", nowMs)) {
          await tx.groupMemberProfile.update({
            where: { id: prof.id },
            data: { rpgState: serializeRpgState(stateWithCd) },
          });
          return [
            uiHeader("RUSSIAN ROULETTE: DOR (BPJS VIP)"),
            "Peluru tepat di kamar #1. Beruntung *BPJS Sultan VIP* aktif sehingga penanganan medis gratis dan kamu tidak masuk UGD.",
            uiField("Biaya UGD", "Rp 0 (ditanggung BPJS)"),
            uiBoldField("Dompet", formatRupiah(prof.moneyBalance)),
            uiField("Bank", formatRupiah(prof.bankBalance)),
          ].join("\n");
        }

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
        if (totalPenalty > 0n) {
          await creditTreasuryInTx(tx, groupJid, totalPenalty);
        }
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
          uiHeader("RUSSIAN ROULETTE: DOR"),
          `Peluru tepat di kamar #1. Kamu dilarikan ke *UGD selama ${formatRemainingDuration(RUSSIAN_UGD_MS)}*.`,
          uiBoldField(
            "Biaya UGD (Kas Negara)",
            `-${formatRupiah(totalPenalty)}${bankDebit > 0n ? ` (Dompet ${formatRupiah(walletDebit)} + Bank ${formatRupiah(bankDebit)})` : ""}`,
          ),
          uiBoldField("Dompet", formatRupiah(updated.moneyBalance)),
          uiField("Bank", formatRupiah(updated.bankBalance)),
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
        uiHeader("RUSSIAN ROULETTE: SELAMAT"),
        `Kamar #${String(chamber)} kosong. Nyalimu berbuah manis.`,
        uiBoldField("Hadiah", `+${formatRupiah(credit)} (+${String(surviveXp)} XP)`),
        uiBoldField("Dompet", formatRupiah(settledProfile.moneyBalance)),
      ].join("\n");
    });
  }
}
