import {
  MemberTransactionAsset,
  MemberTransactionType,
  TenantAuditAction,
} from "@prisma/client";
import { GroupMemberProfileRepository } from "../../../repositories/groupMemberProfile.repository";
import { prisma } from "../../../repositories/prismaClient";
import { TenantAuditRepository } from "../../../repositories/tenantAudit.repository";
import { InvalidAmountError } from "../../../types/memberEconomy";
import { clampMoneyCredit, MAX_SAFE_MONEY_BIGINT } from "../../../utils/currency";
import { lockMemberProfilesInTx } from "../../rpg/economy/concurrencyLock.helper";
import { generateCorrelationId, MAX_SAFE_ECONOMY_INT } from "../memberEconomy.service";
import type {
  AddLimitAllResult,
  AdminAuditStore,
  AdminDb,
  AdminProfileStore,
  AdminTxStore,
  MoneyAdminResult,
} from "./memberAdmin.types";

export async function executeAddLimitAll(
  deps: { profileRepo: AdminProfileStore; auditRepo: AdminAuditStore },
  groupJid: string,
  amount: number,
  actorJid: string,
): Promise<AddLimitAllResult> {
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > MAX_SAFE_ECONOMY_INT) {
    throw new InvalidAmountError("Jumlah harus bilangan bulat positif.");
  }

  if (
    typeof deps.profileRepo.addLimitToAll === "function" &&
    deps.profileRepo.addLimitToAll !== GroupMemberProfileRepository.prototype.addLimitToAll
  ) {
    const result = await deps.profileRepo.addLimitToAll(groupJid, amount);
    await deps.auditRepo.create({
      groupJid,
      actorJid,
      action: TenantAuditAction.QUOTA_ADDED,
      metadata: { amount, affectedCount: result.count, target: "ALL_MEMBERS" },
    });
    return { groupJid, amount, affectedCount: result.count };
  }

  return prisma.$transaction(async (tx) => {
    const profiles = await tx.groupMemberProfile.findMany({ where: { groupJid } });
    if (profiles.length === 0) return { groupJid, amount, affectedCount: 0 };

    await tx.groupMemberProfile.updateMany({
      where: { groupJid },
      data: { limitBalance: { increment: amount }, totalLimitsEarned: { increment: amount } },
    });

    const correlationId = generateCorrelationId();
    await tx.groupMemberTransaction.createMany({
      data: profiles.map((p) => ({
        profileId: p.id,
        groupJid,
        userJid: p.userJid,
        actorJid,
        asset: MemberTransactionAsset.LIMIT,
        type: MemberTransactionType.SUPER_OWNER_ADD,
        amount,
        balanceBefore: p.limitBalance,
        balanceAfter: p.limitBalance + amount,
        correlationId,
      })),
    });

    await new TenantAuditRepository(tx).create({
      groupJid,
      actorJid,
      action: TenantAuditAction.QUOTA_ADDED,
      metadata: { amount, affectedCount: profiles.length, target: "ALL_MEMBERS" },
    });

    return { groupJid, amount, affectedCount: profiles.length };
  });
}

export async function executeAddMoney(
  deps: { profileRepo: AdminProfileStore; txRepo: AdminTxStore; db: AdminDb },
  groupJid: string,
  targetJid: string,
  amount: bigint,
  actorJid?: string,
): Promise<MoneyAdminResult> {
  if (amount <= 0n || amount > MAX_SAFE_MONEY_BIGINT) {
    throw new InvalidAmountError(
      `Nominal harus positif dan maksimal Rp ${MAX_SAFE_MONEY_BIGINT.toLocaleString("id-ID")}.`,
    );
  }

  return deps.db.$transaction(async (tx) => {
    await lockMemberProfilesInTx(tx, groupJid, targetJid);
    const repo = deps.profileRepo.findOrCreate ? deps.profileRepo : new GroupMemberProfileRepository(tx);
    const profile = repo.findOrCreate
      ? await repo.findOrCreate(groupJid, targetJid, tx)
      : await tx.groupMemberProfile.upsert({
          where: { groupJid_userJid: { groupJid, userJid: targetJid } },
          create: { groupJid, userJid: targetJid },
          update: {},
        });
    const credit = clampMoneyCredit(profile.moneyBalance, amount);
    const updated = await tx.groupMemberProfile.update({
      where: { id: profile.id },
      data: {
        moneyBalance: { increment: credit },
        ...(credit > 0n ? { totalMoneyEarned: { increment: credit } } : {}),
      },
    });
    await deps.txRepo.create(
      {
        profileId: profile.id,
        groupJid,
        userJid: targetJid,
        actorJid,
        asset: MemberTransactionAsset.MONEY,
        type: MemberTransactionType.SUPER_OWNER_ADD,
        amount: credit,
        balanceBefore: profile.moneyBalance,
        balanceAfter: updated.moneyBalance,
        correlationId: generateCorrelationId(),
        note: "super_owner_addmoney",
      },
      tx,
    );
    return { targetJid, asset: "Uang Dompet", before: profile.moneyBalance, after: updated.moneyBalance };
  });
}

export async function executeSetMoney(
  deps: { profileRepo: AdminProfileStore; txRepo: AdminTxStore; db: AdminDb },
  groupJid: string,
  targetJid: string,
  amount: bigint,
  actorJid?: string,
): Promise<MoneyAdminResult> {
  if (amount < 0n || amount > MAX_SAFE_MONEY_BIGINT) {
    throw new InvalidAmountError(
      `Nominal harus antara Rp 0 sampai Rp ${MAX_SAFE_MONEY_BIGINT.toLocaleString("id-ID")}.`,
    );
  }

  return deps.db.$transaction(async (tx) => {
    await lockMemberProfilesInTx(tx, groupJid, targetJid);
    const repo = deps.profileRepo.findOrCreate ? deps.profileRepo : new GroupMemberProfileRepository(tx);
    const profile = repo.findOrCreate
      ? await repo.findOrCreate(groupJid, targetJid, tx)
      : await tx.groupMemberProfile.upsert({
          where: { groupJid_userJid: { groupJid, userJid: targetJid } },
          create: { groupJid, userJid: targetJid },
          update: {},
        });
    const updated = await tx.groupMemberProfile.update({
      where: { id: profile.id },
      data: { moneyBalance: amount },
    });
    await deps.txRepo.create(
      {
        profileId: profile.id,
        groupJid,
        userJid: targetJid,
        actorJid,
        asset: MemberTransactionAsset.MONEY,
        type: MemberTransactionType.SUPER_OWNER_SET,
        amount,
        balanceBefore: profile.moneyBalance,
        balanceAfter: updated.moneyBalance,
        correlationId: generateCorrelationId(),
        note: "super_owner_setmoney",
      },
      tx,
    );
    return { targetJid, asset: "Uang Dompet", before: profile.moneyBalance, after: updated.moneyBalance };
  });
}
