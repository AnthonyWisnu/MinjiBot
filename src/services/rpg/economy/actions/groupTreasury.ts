import { MemberTransactionAsset, MemberTransactionType, type GroupMemberProfile, type TenantGroup } from "@prisma/client";
import { AppUserError } from "../../../../errors/appUserError";
import { roleGuard } from "../../../../guards/roleGuard";
import { formatRemainingDuration, MAX_SAFE_MONEY_BIGINT, minBigInt, percentOfBigInt } from "../../../../utils/currency";
import { normalizeUserJid } from "../../../../utils/jid";
import { extractGroupEventStateObject } from "../../../group/groupEventState.store";
import { generateCorrelationId } from "../../../member/memberEconomy.service";
import { computeMemberNetWorthBreakdown, rankProfilesByNetWorth } from "../../netWorth";
import { parseRpgState, serializeRpgState, withDeposito, getPendingWealthTax, withPendingWealthTax } from "../../rpgState";
import { lockTenantOperation, lockTenantRow } from "../../../../repositories/economyLocks.repository";
import { lockMemberProfilesInTx } from "../concurrencyLock.helper";
import {
  DEFAULT_GROUP_TREASURY,
  TOP_WEALTH_TAX_MIN_PERCENT,
  TOP_WEALTH_TAX_MAX_PERCENT,
  TOP_WEALTH_TAX_MAX_TARGETS,
} from "./rpgEconomy.constants";
import type { TopWealthTaxMemberEntry, TopWealthTaxResult } from "./rpgEconomy.types";
import { RpgEconomyContext } from "./rpgEconomyContext";

const TOP_WEALTH_TAX_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export abstract class GroupTreasuryService extends RpgEconomyContext {
  private readonly lastTopTaxByGroup = new Map<string, number>();

  clearTopTaxCooldownCache(): void {
    this.lastTopTaxByGroup.clear();
  }
  async resolveTenantGroup(codeOrGroupJid: string): Promise<TenantGroup | null> {
    const trimmed = codeOrGroupJid.trim();
    if (!trimmed) return null;
    if (trimmed.endsWith("@g.us")) {
      return this.tenantRepo.findByGroupJid(trimmed);
    }
    return this.tenantRepo.findByTenantCode(trimmed.toUpperCase());
  }

  async collectTopWealthTax(
    groupJid: string,
    percent: number,
    actorJid: string,
  ): Promise<TopWealthTaxResult> {
    if (
      !Number.isInteger(percent) ||
      percent < TOP_WEALTH_TAX_MIN_PERCENT ||
      percent > TOP_WEALTH_TAX_MAX_PERCENT
    ) {
      throw new AppUserError(
        `Persentase pajak harus bilangan bulat antara ${String(TOP_WEALTH_TAX_MIN_PERCENT)}% sampai ${String(TOP_WEALTH_TAX_MAX_PERCENT)}%.`,
      );
    }

    const normActor = normalizeUserJid(actorJid);
    const now = new Date();
    let targets: GroupMemberProfile[];

    if (this.profileRepo.listAllByGroup) {
      const allProfiles = await this.profileRepo.listAllByGroup(groupJid);
      const ranked = rankProfilesByNetWorth(allProfiles, now);
      targets = ranked
        .filter((entry) => entry.breakdown.netWorth > 0n)
        .slice(0, TOP_WEALTH_TAX_MAX_TARGETS)
        .map((entry) => entry.profile);
    } else {
      const listTopFn = this.profileRepo.listTopByWealth?.bind(this.profileRepo);
      const rawCandidates = listTopFn
        ? await listTopFn(groupJid, TOP_WEALTH_TAX_MAX_TARGETS + 15)
        : [];
      targets = rawCandidates
        .filter((p) => !roleGuard.isSuperOwner(p.userJid) && p.moneyBalance + p.bankBalance > 0n)
        .slice(0, TOP_WEALTH_TAX_MAX_TARGETS);
    }

    if (targets.length === 0) {
      throw new AppUserError(
        "Belum ada member di Top 10 Net Worth grup ini yang memiliki saldo Dompet/ATM/Deposito untuk dipajaki.",
      );
    }

    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockTenantOperation(tx, groupJid, "topWealthTax");
      await lockTenantRow(tx, groupJid);
      const tenant = await tx.tenantGroup.findUnique({ where: { groupJid } });
      const eventObj = extractGroupEventStateObject(tenant?.groupEventState);
      const persistedSection =
        eventObj.topWealthTax && typeof eventObj.topWealthTax === "object" && !Array.isArray(eventObj.topWealthTax)
          ? (eventObj.topWealthTax as Record<string, unknown>)
          : {};
      const persistedAt =
        typeof persistedSection.lastCollectedAt === "number" && Number.isFinite(persistedSection.lastCollectedAt)
          ? persistedSection.lastCollectedAt
          : 0;
      const lastCollectedAt = Math.max(persistedAt, this.lastTopTaxByGroup.get(groupJid) ?? 0);
      if (lastCollectedAt > 0 && now.getTime() - lastCollectedAt < TOP_WEALTH_TAX_COOLDOWN_MS) {
        const rem = TOP_WEALTH_TAX_COOLDOWN_MS - (now.getTime() - lastCollectedAt);
        throw new AppUserError(`Pajak kekayaan Top 10 sedang cooldown! Coba lagi dalam *${formatRemainingDuration(rem)}*.`);
      }

      await lockMemberProfilesInTx(tx, groupJid, ...targets.map(({ userJid }) => userJid));
      const currentTreasury = tenant?.treasuryBalance ?? DEFAULT_GROUP_TREASURY;
      const taxedMembers: TopWealthTaxMemberEntry[] = [];
      let totalCollected = 0n;

      for (const candidate of targets) {
        const fresh = await tx.groupMemberProfile.findUniqueOrThrow({
          where: { id: candidate.id },
        });
        const freshState = parseRpgState(fresh.rpgState);
        const depPrincipal = freshState.deposito ? BigInt(freshState.deposito.principal) : 0n;
        const taxDue = percentOfBigInt(computeMemberNetWorthBreakdown(fresh, now).netWorth, percent);
        if (taxDue <= 0n) continue;
        const bankTax = minBigInt(fresh.bankBalance, taxDue);
        const walletTax = minBigInt(fresh.moneyBalance, taxDue - bankTax);
        const depositoTax = minBigInt(depPrincipal, taxDue - bankTax - walletTax);
        const totalTax = walletTax + bankTax + depositoTax;
        const pendingTaxAdded = taxDue - totalTax;

        let nextState = freshState;
        if (depositoTax > 0n && freshState.deposito) {
          const nextDepPrincipal = depPrincipal - depositoTax;
          nextState =
            nextDepPrincipal > 0n
              ? withDeposito(freshState, {
                  ...freshState.deposito,
                  principal: nextDepPrincipal.toString(),
                })
              : withDeposito(freshState, null);
        }

        if (pendingTaxAdded > 0n) {
          nextState = withPendingWealthTax(nextState, getPendingWealthTax(nextState) + pendingTaxAdded);
        }
        const debitRes = await tx.groupMemberProfile.updateMany({
          where: {
            id: fresh.id,
            ...(walletTax > 0n ? { moneyBalance: { gte: walletTax } } : {}),
            ...(bankTax > 0n ? { bankBalance: { gte: bankTax } } : {}),
          },
          data: {
            ...(walletTax > 0n ? { moneyBalance: { decrement: walletTax } } : {}),
            ...(bankTax > 0n ? { bankBalance: { decrement: bankTax } } : {}),
            ...(nextState !== freshState ? { rpgState: serializeRpgState(nextState) } : {}),
          },
        });
        if (debitRes.count === 0) {
          continue;
        }

        const wealthBefore = fresh.moneyBalance + fresh.bankBalance + depPrincipal;
        const wealthAfter = wealthBefore - totalTax;

        if (totalTax > 0n) await this.txRepo.create(
          {
            profileId: fresh.id,
            groupJid,
            userJid: fresh.userJid,
            actorJid: normActor,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.TAX_DEBIT,
            amount: -totalTax,
            balanceBefore: wealthBefore,
            balanceAfter: wealthAfter,
            correlationId,
            note: `top10_networth_tax_${String(percent)}pct`,
          },
          tx,
        );

        totalCollected += totalTax;
        taxedMembers.push({
          rank: taxedMembers.length + 1,
          userJid: fresh.userJid,
          wealthBefore,
          walletTax,
          bankTax,
          depositoTax,
          totalTax,
          pendingTaxAdded,
          wealthAfter,
        });
      }

      if (taxedMembers.length === 0) {
        throw new AppUserError("Tidak ada saldo yang cukup untuk dipotong pajak saat ini.");
      }

      const nextTreasury = minBigInt(MAX_SAFE_MONEY_BIGINT, currentTreasury + totalCollected);
      const nowMs = now.getTime();
      if (tenant) {
        const nextEventState = { ...eventObj, topWealthTax: { lastCollectedAt: nowMs } };
        await tx.tenantGroup.update({
          where: { groupJid },
          data: {
            ...(totalCollected > 0n ? { treasuryBalance: nextTreasury } : {}),
            groupEventState: nextEventState,
          },
        });
      }
      this.lastTopTaxByGroup.set(groupJid, nowMs);

      return {
        groupJid,
        percent,
        taxedMembers,
        totalCollected,
        treasuryBalance: nextTreasury,
      };
    });
  }
}
