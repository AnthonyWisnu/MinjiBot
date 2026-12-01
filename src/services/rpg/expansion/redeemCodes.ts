import { applyIncomePolicyInTx } from "../economy/incomePolicy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertEligibleForP2pEconomy } from "../economy/p2pSecurity.guard";
import {
  MemberTransactionAsset,
  MemberTransactionType,
  type GroupRedeemCode,
} from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { lockTenantOperation, lockTenantRow } from "../../../repositories/economyLocks.repository";
import { parseClaimedJids } from "../../../repositories/groupRedeemCode.repository";
import { extractGroupEventStateObject } from "../../group/groupEventState.store";
import { clampMoneyCredit, formatRupiah } from "../../../utils/currency";
import { generateCorrelationId, MAX_SAFE_ECONOMY_INT } from "../../member/memberEconomy.service";
import { LIMIT_PRICE_POINTS } from "../../member/limitPurchase.service";
import { EXCHANGE_MONEY_PER_POINT } from "../../member/wallet/wallet.constants";
import { normalizeUserJid } from "../../../utils/jid";
import { toWibDateKey } from "../../../utils/wibDate";
import { MAX_REDEEM_LIMIT, MAX_REDEEM_MONEY, MAX_REDEEM_CLAIMS } from "./expansion.constants";
import type { RedeemCodeSummary, RedeemResult } from "./expansion.types";
import { ItemTrade } from "./itemTrade";

const DAILY_REDEEM_CREATION_CAP = 3;
const DAILY_TREASURY_REDEEM_CAP = 25_000_000n;
const LIMIT_REDEEM_COST = BigInt(LIMIT_PRICE_POINTS) * EXCHANGE_MONEY_PER_POINT;

export interface CreateRedeemCodeOptions {
  funding?: "treasury" | "wallet";
  nonGlobalEvent?: boolean;
  isSuperOwner?: boolean;
  now?: Date;
}

export abstract class RedeemCodes extends ItemTrade {
  async createRedeemCode(
    groupJid: string,
    createdBy: string,
    rawCode: string,
    rewardLimit: number,
    rewardMoney: bigint,
    maxClaims = 20,
    options: CreateRedeemCodeOptions = {},
  ): Promise<GroupRedeemCode> {
    const code = rawCode.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{3,24}$/.test(code)) {
      throw new AppUserError(
        "Kode redeem harus 3 sampai 24 karakter huruf/angka (boleh pakai _ atau -). Contoh: SULTAN2026",
      );
    }
    if (!Number.isInteger(rewardLimit) || rewardLimit < 0 || rewardLimit > MAX_REDEEM_LIMIT) {
      throw new AppUserError(`Hadiah limit harus 0 sampai ${String(MAX_REDEEM_LIMIT)}.`);
    }
    if (rewardMoney < 0n || rewardMoney > MAX_REDEEM_MONEY) {
      throw new AppUserError(
        `Hadiah uang harus antara Rp 0 sampai ${formatRupiah(MAX_REDEEM_MONEY)}.`,
      );
    }
    if (rewardLimit === 0 && rewardMoney === 0n) {
      throw new AppUserError("Minimal hadiah limit atau hadiah uang harus lebih dari 0.");
    }
    if (!Number.isInteger(maxClaims) || maxClaims < 1 || maxClaims > MAX_REDEEM_CLAIMS) {
      throw new AppUserError(`Kuota klaim harus antara 1 sampai ${String(MAX_REDEEM_CLAIMS)}.`);
    }

    const now = options.now ?? new Date();
    const since = new Date(`${toWibDateKey(now)}T00:00:00+07:00`);
    const actor = normalizeUserJid(createdBy);
    const cost = (rewardMoney + BigInt(rewardLimit) * LIMIT_REDEEM_COST) * BigInt(maxClaims);
    const correlationId = generateCorrelationId();
    return this.db.$transaction(async (tx) => {
      await lockTenantOperation(tx, groupJid, "redeem");
      const existing = await this.redeemRepo.findByGroupAndCode(groupJid, code, tx);
      if (existing) throw new AppUserError(`Kode "${code}" sudah pernah dibuat di grup ini.`);
      const count = this.redeemRepo.countByCreatorSince
        ? await this.redeemRepo.countByCreatorSince(groupJid, actor, since, tx)
        : (await this.redeemRepo.listByGroup(groupJid, 200)).filter(
            (entry) => entry.createdBy === actor && entry.createdAt >= since,
          ).length;
      if (count >= DAILY_REDEEM_CREATION_CAP) {
        throw new AppUserError("Kuota pembuatan kode redeem hari ini sudah habis.");
      }

      if (options.funding !== "treasury") await lockMemberProfilesInTx(tx, groupJid, actor);
      await lockTenantRow(tx, groupJid);
      const tenant = await tx.tenantGroup?.findUnique({ where: { groupJid } });
      if (!tenant) throw new AppUserError("Data grup tidak tersedia untuk pembuatan kode.");
      if (options.nonGlobalEvent && !tenant.excludedFromGlobal) {
        throw new AppUserError(
          "Kode event non-global hanya tersedia di grup yang dikecualikan dari Top Global.",
        );
      }

      if (options.funding === "treasury") {
        if (!options.isSuperOwner && !tenant.excludedFromGlobal) {
          throw new AppUserError(
            "Pembuatan kode redeem memakai Kas Negara hanya untuk Super Owner atau grup non-global. Gunakan sumber dompet pribadi (.buatkode ... dompet).",
          );
        }
        const todayKey = toWibDateKey(now);
        const eventObj = extractGroupEventStateObject(tenant.groupEventState);
        const rawRedeem =
          eventObj.redeem && typeof eventObj.redeem === "object" && !Array.isArray(eventObj.redeem)
            ? (eventObj.redeem as Record<string, unknown>)
            : {};
        const prevDate = typeof rawRedeem.dateKey === "string" ? rawRedeem.dateKey : "";
        const prevFunded =
          prevDate === todayKey && typeof rawRedeem.funded === "string" && /^\d+$/.test(rawRedeem.funded)
            ? BigInt(rawRedeem.funded)
            : 0n;
        const nextFunded = prevFunded + cost;
        if (nextFunded > DAILY_TREASURY_REDEEM_CAP) {
          throw new AppUserError(
            `Dana kas grup untuk pembuatan kode redeem maksimal ${formatRupiah(DAILY_TREASURY_REDEEM_CAP)}/hari (terpakai: ${formatRupiah(prevFunded)}).`,
          );
        }
        if (tenant.treasuryBalance < cost) {
          throw new AppUserError(
            `Kas grup perlu ${formatRupiah(cost)} untuk mendanai seluruh kuota kode.`,
          );
        }
        const nextEventState = {
          ...eventObj,
          redeem: { dateKey: todayKey, funded: nextFunded.toString() },
        };
        await tx.tenantGroup?.update({
          where: { groupJid },
          data: {
            treasuryBalance: tenant.treasuryBalance - cost,
            groupEventState: nextEventState,
          },
        });
      } else {
        const profile = await this.profileRepo.findOrCreate(groupJid, actor, tx);
        assertEligibleForP2pEconomy(profile, now.getTime());
        const debit = await tx.groupMemberProfile.updateMany({
          where: { id: profile.id, moneyBalance: { gte: cost } },
          data: { moneyBalance: { decrement: cost } },
        });
        if (debit.count === 0) {
          throw new AppUserError(
            `Dompet perlu ${formatRupiah(cost)} untuk mendanai seluruh kuota kode.`,
          );
        }
        await this.txRepo.create(
          {
            profileId: profile.id,
            groupJid,
            userJid: actor,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.RPG_LOSS,
            amount: -cost,
            balanceBefore: profile.moneyBalance,
            balanceAfter: profile.moneyBalance - cost,
            correlationId,
            note: `redeem_funding:${code}`,
          },
          tx,
        );
      }

      return this.redeemRepo.create(
        {
          groupJid,
          code,
          rewardLimit,
          rewardMoney,
          maxClaims,
          createdBy: actor,
          nonGlobalEvent: options.nonGlobalEvent,
          createdAt: now,
        },
        tx,
      );
    });
  }

  async listRedeemCodes(groupJid: string): Promise<RedeemCodeSummary[]> {
    const records = await this.redeemRepo.listByGroup(groupJid, 15);
    return records.map((item) => ({
      code: item.code,
      rewardLimit: item.rewardLimit,
      rewardMoney: item.rewardMoney,
      maxClaims: item.maxClaims,
      claimsUsed: parseClaimedJids(item.claimedByJids).length,
    }));
  }

  async redeemCode(
    groupJid: string,
    userJid: string,
    rawCode: string,
    now: Date = new Date(),
  ): Promise<RedeemResult> {
    const code = rawCode.trim().toUpperCase();
    if (!code) {
      throw new AppUserError("Masukkan kode redeem. Contoh: .redeem SULTAN2026");
    }

    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockTenantOperation(tx, groupJid, "redeem");
      const record = await this.redeemRepo.findByGroupAndCode(groupJid, code, tx);
      if (!record) {
        throw new AppUserError(`Kode redeem "${code}" tidak ditemukan di grup ini.`);
      }
      if (record.nonGlobalEvent) {
        const tenant = await tx.tenantGroup?.findUnique({ where: { groupJid } });
        if (!tenant?.excludedFromGlobal)
          throw new AppUserError("Kode event ini hanya berlaku di grup non-global.");
      }
      const normUser = normalizeUserJid(userJid);
      if (normUser === normalizeUserJid(record.createdBy)) {
        throw new AppUserError("Pembuat kode redeem tidak bisa mengklaim kodenya sendiri!");
      }
      if (record.expiresAt && record.expiresAt.getTime() <= now.getTime()) {
        throw new AppUserError(`Kode redeem "${code}" sudah kedaluwarsa.`);
      }

      const claimed = parseClaimedJids(record.claimedByJids);
      if (claimed.some((j) => normalizeUserJid(j) === normUser)) {
        throw new AppUserError(`Kamu sudah pernah mengklaim kode "${code}".`);
      }
      if (claimed.length >= record.maxClaims) {
        throw new AppUserError(`Kuota klaim untuk kode "${code}" sudah habis.`);
      }

      const nextClaimed = [...claimed, normUser];
      await this.redeemRepo.updateClaimedBy(record.id, nextClaimed, tx);

      await lockMemberProfilesInTx(tx, groupJid, normUser);

      const profile = await this.profileRepo.findOrCreate(groupJid, normUser, tx);
      if (
        Math.max(profile.limitBalance, profile.totalLimitsEarned) + record.rewardLimit >
          MAX_SAFE_ECONOMY_INT ||
        Math.max(profile.pointsBalance, profile.totalPointsEarned) + record.rewardPoints >
          MAX_SAFE_ECONOMY_INT
      ) {
        throw new AppUserError("Hadiah kode akan melebihi batas saldo.");
      }
      const moneyCredit = clampMoneyCredit(profile.moneyBalance, record.rewardMoney);

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          ...(record.rewardLimit > 0
            ? {
                limitBalance: { increment: record.rewardLimit },
                totalLimitsEarned: { increment: record.rewardLimit },
              }
            : {}),
          ...(moneyCredit > 0n
            ? {
                moneyBalance: { increment: moneyCredit },
                totalMoneyEarned: { increment: moneyCredit },
              }
            : {}),
          ...(record.rewardPoints > 0
            ? {
                pointsBalance: { increment: record.rewardPoints },
                totalPointsEarned: { increment: record.rewardPoints },
              }
            : {}),
        },
      });

      if (moneyCredit > 0n) {
        await this.txRepo.create(
          {
            profileId: profile.id,
            groupJid,
            userJid: normUser,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.BANSOS_REWARD,
            amount: moneyCredit,
            balanceBefore: profile.moneyBalance,
            balanceAfter: updated.moneyBalance,
            correlationId,
            note: `redeem:${code}`,
          },
          tx,
        );
      }

      if (record.rewardLimit > 0) {
        await this.txRepo.create(
          {
            profileId: profile.id,
            groupJid,
            userJid: normUser,
            asset: MemberTransactionAsset.LIMIT,
            type: MemberTransactionType.BANSOS_REWARD,
            amount: record.rewardLimit,
            balanceBefore: profile.limitBalance,
            balanceAfter: updated.limitBalance,
            correlationId,
            note: `redeem_limit:${code}`,
          },
          tx,
        );
      }

      const settledProfile = await applyIncomePolicyInTx({
        tx,
        profile: updated,
        grossIncome: moneyCredit,
        correlationId: correlationId,
        txRepo: this.txRepo,
        now: now,
      });
      return {
        code,
        rewardLimit: record.rewardLimit,
        rewardMoney: moneyCredit,
        rewardPoints: record.rewardPoints,
        claimsUsed: nextClaimed.length,
        maxClaims: record.maxClaims,
        currentLimit: updated.limitBalance,
        currentMoney: settledProfile.moneyBalance,
      };
    });
  }
}
