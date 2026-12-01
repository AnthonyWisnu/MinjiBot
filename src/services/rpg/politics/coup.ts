import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { formatRemainingDuration, formatRupiah } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { resolveEffectiveLevel } from "../../member/level.service";
import { COUP_GROUP_COOLDOWN_MS } from "../cooldownCatalog";
import { getRemainingJailMs, parseRpgState, serializeRpgState, withJailUntil } from "../rpgState";
import {
  PRESIDENCY_TERM_MS,
  COUP_MIN_LEVEL,
  COUP_COST,
  COUP_SUCCESS_RATE,
  COUP_FAIL_JAIL_MS,
  COUP_SUCCESS_XP,
} from "./politics.constants";
import type { GroupPresidency, CoupResult } from "./politics.types";
import { TreasuryDistribution } from "./treasuryDistribution";

export abstract class Coup extends TreasuryDistribution {
  async attemptCoup(
    groupJid: string,
    challengerJid: string,
    now: Date = new Date(),
  ): Promise<CoupResult> {
    return this.politicsMutex.run(groupJid, async () => {
      await this.hydratePoliticsState(groupJid);
      const normChallenger = normalizeUserJid(challengerJid);
      const nowMs = now.getTime();
      const president = this.getActivePresident(groupJid, now);

      if (!president) {
        throw new AppUserError(
          "Tidak ada Presiden aktif yang bisa dikudeta. Gelar pemilihan lewat *.pemilu*!",
        );
      }
      if (president.presidentJid === normChallenger) {
        throw new AppUserError("Kamu sendiri Presidennya! Tidak bisa mengkudeta dirimu sendiri.");
      }

      const lastCoupAt = this.coupCooldowns.get(groupJid) ?? 0;
      if (lastCoupAt > 0 && nowMs - lastCoupAt < COUP_GROUP_COOLDOWN_MS) {
        const rem = COUP_GROUP_COOLDOWN_MS - (nowMs - lastCoupAt);
        throw new AppUserError(
          `Pasukan pengamanan Istana masih siaga penuh! Kudeta berikutnya bisa dicoba ${formatRemainingDuration(rem)} lagi.`,
        );
      }

      const formerPresidentJid = president.presidentJid;
      const success = this.random.chance(COUP_SUCCESS_RATE);
      const correlationId = generateCorrelationId();

      const txRes = await this.db.$transaction(async (tx) => {
        await this.lockPoliticsInTx(tx, groupJid);
        await lockMemberProfilesInTx(tx, groupJid, normChallenger);
        const profile = await this.profileRepo.findOrCreate(groupJid, normChallenger, tx);
        const state = parseRpgState(profile.rpgState);
        const jailRem = getRemainingJailMs(state, nowMs);
        if (jailRem > 0) {
          throw new AppUserError(
            `Kamu masih dipenjara (${formatRemainingDuration(jailRem)} lagi). Bebas dulu sebelum merencanakan kudeta!`,
          );
        }

        const playerLevel = resolveEffectiveLevel(profile);
        if (playerLevel < COUP_MIN_LEVEL) {
          throw new AppUserError(
            `Syarat aksi *.kudeta* minimal Level ${String(COUP_MIN_LEVEL)} (levelmu saat ini Lv.${String(playerLevel)}).`,
          );
        }
        if (profile.moneyBalance < COUP_COST) {
          throw new AppUserError(
            `Dana mobilisasi massa kudeta sebesar ${formatRupiah(COUP_COST)}, dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
          );
        }

        const nextState = success ? state : withJailUntil(state, nowMs + COUP_FAIL_JAIL_MS);
        const debitRes = await tx.groupMemberProfile.updateMany({
          where: { id: profile.id, moneyBalance: { gte: COUP_COST } },
          data: {
            moneyBalance: { decrement: COUP_COST },
            ...(success ? { experience: { increment: COUP_SUCCESS_XP } } : {}),
            rpgState: serializeRpgState(nextState),
          },
        });
        if (debitRes.count === 0) {
          throw new AppUserError("Saldo dompet tidak cukup untuk membiayai kudeta.");
        }

        const updated = await tx.groupMemberProfile.findUniqueOrThrow({
          where: { id: profile.id },
        });
        await this.txRepo.create(
          {
            profileId: profile.id,
            groupJid,
            userJid: normChallenger,
            targetUserJid: formerPresidentJid,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.RPG_LOSS,
            amount: -COUP_COST,
            balanceBefore: profile.moneyBalance,
            balanceAfter: updated.moneyBalance,
            correlationId,
            note: success ? "kudeta_sukses" : "kudeta_gagal",
          },
          tx,
        );

        if (success) {
          await this.txRepo.create(
            {
              profileId: profile.id,
              groupJid,
              userJid: normChallenger,
              asset: MemberTransactionAsset.EXPERIENCE,
              type: MemberTransactionType.GAME_REWARD,
              amount: COUP_SUCCESS_XP,
              balanceBefore: profile.experience,
              balanceAfter: updated.experience,
              correlationId,
              note: "kudeta_berhasil",
            },
            tx,
          );
        }

        const treasuryBalance = await this.creditTreasuryInTx(tx, groupJid, COUP_COST);
        this.coupCooldowns.set(groupJid, nowMs);

        if (success) {
          const nextPresidency: GroupPresidency = {
            groupJid,
            presidentJid: normChallenger,
            slogan: "Rezim Baru Hasil Kudeta!",
            electedAt: nowMs,
            termEndsAt: president.termEndsAt > nowMs ? president.termEndsAt : nowMs + PRESIDENCY_TERM_MS,
            totalDistributed: 0n,
            lastBudgetAt: president.lastBudgetAt,
            lastPeopleSubsidyDay: president.lastPeopleSubsidyDay,
            coupsRepelled: 0,
            viaCoup: true,
          };
          this.presidencies.set(groupJid, nextPresidency);
          await this.persistPoliticsState(groupJid, nowMs, tx);
          return { currentMoney: updated.moneyBalance, treasuryBalance, nextPresidency };
        }

        president.coupsRepelled += 1;
        await this.persistPoliticsState(groupJid, nowMs, tx);
        return { currentMoney: updated.moneyBalance, treasuryBalance, nextPresidency: null };
      });

      if (success && txRes.nextPresidency) {
        return {
          success: true,
          challengerJid: normChallenger,
          formerPresidentJid,
          costPaid: COUP_COST,
          currentMoney: txRes.currentMoney,
          treasuryBalance: txRes.treasuryBalance,
          jailMinutes: 0,
          xpGained: COUP_SUCCESS_XP,
          termEndsAt: txRes.nextPresidency.termEndsAt,
          coupsRepelled: 0,
        };
      }

      return {
        success: false,
        challengerJid: normChallenger,
        formerPresidentJid,
        costPaid: COUP_COST,
        currentMoney: txRes.currentMoney,
        treasuryBalance: txRes.treasuryBalance,
        jailMinutes: Math.round(COUP_FAIL_JAIL_MS / 60_000),
        xpGained: 0,
        termEndsAt: president.termEndsAt,
        coupsRepelled: president.coupsRepelled,
      };
    });
  }
}
