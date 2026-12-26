import {
  MemberTransactionAsset,
  MemberTransactionType,
  type GroupMemberProfile,
} from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { roleGuard } from "../../../guards/roleGuard";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { applyIncomePolicyInTx } from "../economy/incomePolicy.service";
import { assertPlayerFree } from "../economy/playerStatus.guard";
import { parseRpgState } from "../rpgState";
import {
  clampMoneyCredit,
  formatRemainingDuration,
  formatRupiah,
  minBigInt,
} from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { msUntilNextWibMidnight, toWibDateKey } from "../../../utils/wibDate";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { selectNonTop10NetWorthCandidates } from "../netWorth";
import { BUDGET_COOLDOWN_MS } from "../cooldownCatalog";
import { DEFAULT_GROUP_TREASURY } from "../rpgEconomy.service";
import {
  BUDGET_MIN_AMOUNT,
  BUDGET_DEFAULT_AMOUNT,
  BUDGET_MAX_AMOUNT,
  BUDGET_MAX_PER_RECIPIENT,
  BUDGET_MAX_RECIPIENTS,
  DANARAKYAT_MIN_AMOUNT,
  DANARAKYAT_DEFAULT_AMOUNT,
  DANARAKYAT_MAX_AMOUNT,
  DANARAKYAT_MAX_PER_RECIPIENT,
} from "./politics.constants";
import type { PoliticsTx } from "./politics.ports";
import type { DistributeBudgetResult } from "./politics.types";
import { Presidency } from "./presidency";

export abstract class TreasuryDistribution extends Presidency {
  async distributeBudget(
    groupJid: string,
    actorJid: string,
    amount: bigint = BUDGET_DEFAULT_AMOUNT,
    now: Date = new Date(),
  ): Promise<DistributeBudgetResult> {
    return this.politicsMutex.run(groupJid, async () => {
      await this.hydratePoliticsState(groupJid);
      const normActor = normalizeUserJid(actorJid);
      const nowMs = now.getTime();
      const president = this.getActivePresident(groupJid, now);

      if (!president) {
        throw new AppUserError(
          "Belum ada Presiden Grup aktif. Gelar pemilihan dulu lewat *.pemilu*!",
        );
      }
      if (president.presidentJid !== normActor) {
        throw new AppUserError(
          "Hanya Presiden Grup yang sedang menjabat yang boleh mencairkan Kas Negara lewat *.bagianggaran*.",
        );
      }
      if (president.lastBudgetAt > 0 && nowMs - president.lastBudgetAt < BUDGET_COOLDOWN_MS) {
        const rem = BUDGET_COOLDOWN_MS - (nowMs - president.lastBudgetAt);
        throw new AppUserError(
          `Pencairan anggaran baru saja dilakukan. Tunggu ${formatRemainingDuration(rem)} lagi.`,
        );
      }
      if (amount < BUDGET_MIN_AMOUNT || amount > BUDGET_MAX_AMOUNT) {
        throw new AppUserError(
          `Nominal anggaran harus antara ${formatRupiah(BUDGET_MIN_AMOUNT)} sampai ${formatRupiah(BUDGET_MAX_AMOUNT)}.`,
        );
      }

      const rawProfiles = await this.profileRepo.listRecentActiveProfiles(
        groupJid,
        normActor,
        BUDGET_MAX_RECIPIENTS + 10,
      );
      const activeProfiles = rawProfiles
        .filter((p) => !roleGuard.isSuperOwner(p.userJid))
        .slice(0, BUDGET_MAX_RECIPIENTS);
      if (activeProfiles.length === 0) {
        throw new AppUserError(
          "Belum ada warga aktif lain di grup ini yang bisa menerima pembagian anggaran.",
        );
      }

      const perMemberRaw = amount / BigInt(activeProfiles.length);
      const perMember = minBigInt(BUDGET_MAX_PER_RECIPIENT, perMemberRaw);
      if (perMember <= 0n) {
        throw new AppUserError("Nominal anggaran terlalu kecil untuk dibagikan ke warga aktif.");
      }

      const txRes = await this.executeTreasuryDistributionInTx(
        groupJid,
        normActor,
        activeProfiles,
        perMember,
        "presiden_bagianggaran",
        nowMs,
        async (tx, distributedActual) => {
          president.lastBudgetAt = nowMs;
          president.totalDistributed += distributedActual;
          await this.persistPoliticsState(groupJid, nowMs, tx);
        },
      );

      return {
        presidentJid: normActor,
        requestedAmount: amount,
        distributedTotal: txRes.distributedActual,
        perMember,
        recipients: txRes.recipients,
        remainingTreasury: txRes.remainingTreasury,
        totalPresidentDistributed: president.totalDistributed,
      };
    });
  }

  async distributePeopleSubsidy(
    groupJid: string,
    actorJid: string,
    amount: bigint = DANARAKYAT_DEFAULT_AMOUNT,
    now: Date = new Date(),
  ): Promise<DistributeBudgetResult> {
    return this.politicsMutex.run(groupJid, async () => {
      await this.hydratePoliticsState(groupJid);
      const normActor = normalizeUserJid(actorJid);
      const todayKey = toWibDateKey(now);
      const president = this.getActivePresident(groupJid, now);

      if (!president) {
        throw new AppUserError(
          "Belum ada Presiden Grup aktif. Gelar pemilihan dulu lewat *.pemilu*!",
        );
      }
      if (president.presidentJid !== normActor) {
        throw new AppUserError(
          "Hanya Presiden Grup yang sedang menjabat yang boleh mencairkan *.danarakyat* dari Kas Negara.",
        );
      }
      if (president.lastPeopleSubsidyDay === todayKey) {
        const waitMs = msUntilNextWibMidnight(now);
        throw new AppUserError(
          `Dana Rakyat hari ini sudah dicairkan! Reset pukul 00:00 WIB (*${formatRemainingDuration(waitMs)}* lagi).`,
        );
      }
      if (amount < DANARAKYAT_MIN_AMOUNT || amount > DANARAKYAT_MAX_AMOUNT) {
        throw new AppUserError(
          `Nominal Dana Rakyat harus antara ${formatRupiah(DANARAKYAT_MIN_AMOUNT)} sampai ${formatRupiah(DANARAKYAT_MAX_AMOUNT)}.`,
        );
      }

      const allProfiles = this.profileRepo.listAllByGroup
        ? await this.profileRepo.listAllByGroup(groupJid)
        : await this.profileRepo.listRecentActiveProfiles(groupJid, normActor, 50);

      const selection = selectNonTop10NetWorthCandidates(allProfiles, [normActor], now);
      const activeNonTop = selection.candidates.filter((entry) => entry.profile.messageCount > 0);
      const pool = (activeNonTop.length > 0 ? activeNonTop : selection.candidates)
        .sort((a, b) => b.profile.lastActiveAt.getTime() - a.profile.lastActiveAt.getTime())
        .slice(0, BUDGET_MAX_RECIPIENTS)
        .map((entry) => entry.profile);

      if (pool.length === 0) {
        throw new AppUserError(
          "Belum ada warga di luar Top 10 Net Worth yang bisa menerima Dana Rakyat.",
        );
      }

      const perMember = minBigInt(DANARAKYAT_MAX_PER_RECIPIENT, amount / BigInt(pool.length));
      if (perMember <= 0n) {
        throw new AppUserError("Nominal Dana Rakyat terlalu kecil untuk dibagikan.");
      }

      const txRes = await this.executeTreasuryDistributionInTx(
        groupJid,
        normActor,
        pool,
        perMember,
        "presiden_danarakyat_non_top10",
        now.getTime(),
        async (tx, distributedActual) => {
          president.lastPeopleSubsidyDay = todayKey;
          president.totalDistributed += distributedActual;
          await this.persistPoliticsState(groupJid, now.getTime(), tx);
        },
      );

      return {
        presidentJid: normActor,
        requestedAmount: amount,
        distributedTotal: txRes.distributedActual,
        perMember,
        recipients: txRes.recipients,
        remainingTreasury: txRes.remainingTreasury,
        totalPresidentDistributed: president.totalDistributed,
      };
    });
  }

  private async executeTreasuryDistributionInTx(
    groupJid: string,
    normActor: string,
    recipientsProfiles: GroupMemberProfile[],
    perMember: bigint,
    note: string,
    nowMs: number,
    onCommittedInTx?: (tx: PoliticsTx, distributedActual: bigint) => Promise<void>,
  ): Promise<{ recipients: string[]; distributedActual: bigint; remainingTreasury: bigint }> {
    const totalToDistribute = perMember * BigInt(recipientsProfiles.length);
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await this.lockPoliticsInTx(tx, groupJid);
      await lockMemberProfilesInTx(
        tx,
        groupJid,
        normActor,
        ...recipientsProfiles.map((candidate) => candidate.userJid),
      );
      const actorProfile = await this.profileRepo.findOrCreate(groupJid, normActor, tx);
      assertPlayerFree(parseRpgState(actorProfile.rpgState), nowMs, "mencairkan Kas Negara");
      let remainingTreasury = DEFAULT_GROUP_TREASURY;
      let treasuryBefore = DEFAULT_GROUP_TREASURY;
      let tenantExists = false;
      if (tx.tenantGroup) {
        const tenant = await tx.tenantGroup.findUnique({ where: { groupJid } });
        treasuryBefore = tenant?.treasuryBalance ?? DEFAULT_GROUP_TREASURY;
        tenantExists = Boolean(tenant);
        if (treasuryBefore < totalToDistribute) {
          throw new AppUserError(
            `Kas Negara tidak cukup! Saldo Kas Negara: ${formatRupiah(treasuryBefore)}.`,
          );
        }
      }

      const recipients: string[] = [];
      let distributedActual = 0n;

      for (const candidate of recipientsProfiles) {
        const fresh = await tx.groupMemberProfile.findUniqueOrThrow({
          where: { id: candidate.id },
        });
        const credit = clampMoneyCredit(fresh.moneyBalance, perMember);
        if (credit <= 0n) continue;

        const updated = await tx.groupMemberProfile.update({
          where: { id: fresh.id },
          data: {
            moneyBalance: { increment: credit },
            totalMoneyEarned: { increment: credit },
          },
        });
        await this.txRepo.create(
          {
            profileId: fresh.id,
            groupJid,
            userJid: fresh.userJid,
            actorJid: normActor,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.BANSOS_REWARD,
            amount: credit,
            balanceBefore: fresh.moneyBalance,
            balanceAfter: updated.moneyBalance,
            correlationId,
            note,
          },
          tx,
        );
        await applyIncomePolicyInTx({
          tx,
          profile: updated,
          grossIncome: credit,
          correlationId,
          txRepo: this.txRepo,
          now: new Date(nowMs),
        });
        recipients.push(fresh.userJid);
        distributedActual += credit;
      }

      if (tx.tenantGroup && tenantExists && distributedActual > 0n) {
        if (tx.tenantGroup.updateMany) {
          const deb = await tx.tenantGroup.updateMany({
            where: { groupJid, treasuryBalance: { gte: distributedActual } },
            data: { treasuryBalance: { decrement: distributedActual } },
          });
          if (deb.count === 0) {
            throw new AppUserError("Kas Negara tidak mencukupi untuk mencairkan dana.");
          }
          const refreshed = await tx.tenantGroup.findUnique({ where: { groupJid } });
          remainingTreasury = refreshed?.treasuryBalance ?? treasuryBefore - distributedActual;
        } else {
          const upd = await tx.tenantGroup.update({
            where: { groupJid },
            data: { treasuryBalance: { decrement: distributedActual } },
          });
          remainingTreasury = upd.treasuryBalance;
        }
      } else {
        remainingTreasury = treasuryBefore;
      }

      if (onCommittedInTx) {
        await onCommittedInTx(tx, distributedActual);
      }

      return { recipients, distributedActual, remainingTreasury };
    });
  }
}
