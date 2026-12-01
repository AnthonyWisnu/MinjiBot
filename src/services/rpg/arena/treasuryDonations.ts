import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertEligibleForP2pEconomy } from "../economy/p2pSecurity.guard";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import {
  clampMoneyCredit,
  formatRemainingDuration,
  formatRupiah,
  minBigInt,
} from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { toWibDateKey } from "../../../utils/wibDate";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { SEDEKAH_COOLDOWN_MS } from "../cooldownCatalog";
import { selectNonTop10NetWorthCandidates } from "../netWorth";
import { DEFAULT_GROUP_TREASURY } from "../rpgEconomy.service";
import {
  getRemainingCooldownMs,
  getRemainingDailyGiveawayAllowance,
  parseRpgState,
  serializeRpgState,
  withDailyActivityUpdated,
  withDonatedAdded,
  withUpdatedCooldown,
} from "../rpgState";
import { SEDEKAH_MIN_AMOUNT, SEDEKAH_MAX_AMOUNT, SEDEKAH_MAX_RECIPIENTS } from "./arena.constants";
import type { SedekahRecipientEntry, SedekahResult } from "./arena.types";
import { PointShop } from "./pointShop";

export abstract class TreasuryDonations extends PointShop {
  async donateToTreasury(
    groupJid: string,
    userJid: string,
    amount: bigint,
    nowMs = Date.now(),
  ): Promise<SedekahResult> {
    if (amount < SEDEKAH_MIN_AMOUNT || amount > SEDEKAH_MAX_AMOUNT) {
      throw new AppUserError(
        `Nominal sedekah antara ${formatRupiah(SEDEKAH_MIN_AMOUNT)} sampai ${formatRupiah(SEDEKAH_MAX_AMOUNT)}.`,
      );
    }

    const normUser = normalizeUserJid(userJid);
    const correlationId = generateCorrelationId();
    // Anti-inflation balanced XP: 15..90 XP (termasuk booster .eventxp jika aktif)
    const units = Number(minBigInt(15n, amount / 500_000n));
    const xpGained = applyGroupXpEvent(groupJid, Math.max(15, Math.min(90, units * 6)), nowMs);
    const nowDate = new Date(nowMs);

    const allProfiles = this.profileRepo.listAllByGroup
      ? await this.profileRepo.listAllByGroup(groupJid)
      : await this.profileRepo.listRecentActiveProfiles(groupJid, normUser, 50);

    const selection = selectNonTop10NetWorthCandidates(allProfiles, [normUser], nowDate);
    if (selection.candidates.length === 0) {
      throw new AppUserError(
        "Belum ada warga lain di luar Top 10 Net Worth yang bisa menerima sedekahmu saat ini.",
      );
    }

    // Skala jumlah penerima sesuai nominal sedekah (500rb..2jt: maks 3, 2jt..10jt: maks 5, >=10jt: maks 10)
    // Prioritaskan kandidat non-Top-10 yang aktif chat lebih dulu, lalu penuhi sisa slot agar tidak terkunci ke 1 orang saja.
    const desiredCap =
      amount >= 10_000_000n ? SEDEKAH_MAX_RECIPIENTS : amount >= 2_000_000n ? 5 : 3;
    const targetCount = Math.min(desiredCap, selection.candidates.length);
    const activePool = this.shuffleList(
      selection.candidates.filter((c) => c.profile.messageCount > 0).map((c) => c.profile),
    );
    const dormantPool = this.shuffleList(
      selection.candidates.filter((c) => c.profile.messageCount <= 0).map((c) => c.profile),
    );
    const chosenRecipients = [...activePool, ...dormantPool].slice(0, targetCount);

    const payouts: SedekahRecipientEntry[] = [];
    let remainingAmount = amount;
    for (let idx = 0; idx < chosenRecipients.length; idx += 1) {
      const targetProf = chosenRecipients[idx];
      if (!targetProf) continue;
      const quotaLeft = chosenRecipients.length - idx;
      const slice =
        quotaLeft <= 1
          ? remainingAmount
          : this.computeRandomBigIntSlice(remainingAmount, quotaLeft, 1_000n);
      remainingAmount -= slice;
      if (slice > 0n) {
        payouts.push({ userJid: targetProf.userJid, amount: slice });
      }
    }

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(
        tx,
        groupJid,
        normUser,
        ...payouts.map(({ userJid }) => userJid),
      );
      const profile = await this.profileRepo.findOrCreate(groupJid, normUser, tx);
      const state = assertEligibleForP2pEconomy(profile, nowMs);
      const cdRem = getRemainingCooldownMs(state, "sedekah", SEDEKAH_COOLDOWN_MS, nowMs);
      if (cdRem > 0) {
        throw new AppUserError(
          `Kamu baru saja bersedekah. Bisa *.sedekah* lagi dalam *${formatRemainingDuration(cdRem)}*.`,
        );
      }

      if (profile.moneyBalance < amount) {
        throw new AppUserError(
          `Dompetmu kurang! Saldo dompet: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const nextState = withUpdatedCooldown(withDonatedAdded(state, amount), "sedekah", nowMs);
      const debitRes = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: amount } },
        data: {
          moneyBalance: { decrement: amount },
          experience: { increment: xpGained },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (debitRes.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup saat bersedekah.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      const tenant = tx.tenantGroup
        ? await tx.tenantGroup.findUnique({ where: { groupJid } })
        : null;
      const treasuryBalance = tenant?.treasuryBalance ?? DEFAULT_GROUP_TREASURY;

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid: normUser,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.GIFT_SENT,
          amount: -amount,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `sedekah_acak_${String(payouts.length)}org`,
        },
        tx,
      );

      const todayKey = toWibDateKey(nowDate);
      let distributedTotal = 0n;
      const settledRecipients: SedekahRecipientEntry[] = [];
      for (const payout of payouts) {
        const recProfile = await this.profileRepo.findOrCreate(groupJid, payout.userJid, tx);
        const recState = parseRpgState(recProfile.rpgState);
        const allowance = getRemainingDailyGiveawayAllowance(recState, todayKey);
        const cappedAmount = minBigInt(payout.amount, allowance);
        if (cappedAmount <= 0n) continue;
        const credit = clampMoneyCredit(recProfile.moneyBalance, cappedAmount);
        if (credit <= 0n) continue;

        const nextRecState = withDailyActivityUpdated(recState, todayKey, {
          giveawayReceivedDelta: credit,
        });
        const updatedRec = await tx.groupMemberProfile.update({
          where: { id: recProfile.id },
          data: {
            moneyBalance: { increment: credit },
            totalMoneyEarned: { increment: credit },
            rpgState: serializeRpgState(nextRecState),
          },
        });
        await this.txRepo.create(
          {
            profileId: recProfile.id,
            groupJid,
            userJid: recProfile.userJid,
            actorJid: normUser,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.GIFT_RECEIVED,
            amount: credit,
            balanceBefore: recProfile.moneyBalance,
            balanceAfter: updatedRec.moneyBalance,
            correlationId,
            note: "sedekah_non_top10",
          },
          tx,
        );
        distributedTotal += credit;
        settledRecipients.push({ userJid: recProfile.userJid, amount: credit });
      }
      if (settledRecipients.length === 0) {
        throw new AppUserError(
          "Semua calon penerima sedekah sudah mencapai batas penerimaan giveaway harian (Rp 5 Jt/hari WIB).",
        );
      }
      const unspentRefund = amount - distributedTotal;
      let finalTotalDonated = BigInt(nextState.totalDonated);
      if (unspentRefund > 0n) {
        const correctedState = withUpdatedCooldown(
          withDonatedAdded(state, distributedTotal),
          "sedekah",
          nowMs,
        );
        finalTotalDonated = BigInt(correctedState.totalDonated);
        await tx.groupMemberProfile.update({
          where: { id: profile.id },
          data: {
            moneyBalance: { increment: unspentRefund },
            rpgState: serializeRpgState(correctedState),
          },
        });
      }

      return {
        amountDonated: distributedTotal,
        distributedTotal,
        recipients: settledRecipients,
        usedSmallGroupFallback: selection.usedSmallGroupFallback,
        xpGained,
        totalDonatedAllTime: finalTotalDonated,
        currentMoney: updated.moneyBalance + unspentRefund,
        treasuryBalance,
      };
    });
  }

  private shuffleList<T>(items: readonly T[]): T[] {
    const shuffled = [...items];
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
      const j = this.random.intBetween(0, i);
      const tmp = shuffled[i];
      const swap = shuffled[j];
      if (tmp !== undefined && swap !== undefined) {
        shuffled[i] = swap;
        shuffled[j] = tmp;
      }
    }
    return shuffled;
  }
}
