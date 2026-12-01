import type { TenantGroup } from "@prisma/client";
import {
  GroupMemberProfileRepository,
  INITIAL_LIMIT_BALANCE,
} from "../../repositories/groupMemberProfile.repository";
import { GroupMemberTransactionRepository } from "../../repositories/groupMemberTransaction.repository";
import { prisma } from "../../repositories/prismaClient";
import { TenantAuditRepository } from "../../repositories/tenantAudit.repository";
import { TenantGroupRepository } from "../../repositories/tenantGroup.repository";
import { executeMaxOutMemberAccount } from "./admin/maxAccount.helper";
import { executeAddLimitAll, executeAddMoney, executeSetMoney } from "./admin/memberAdminMoney.helper";
import { markGroupTaintedForCurrentSeason } from "./admin/taintGroup.helper";
import type {
  AddLimitAllResult,
  AdminAuditStore,
  AdminDb,
  AdminEconomyService,
  AdminProfileStore,
  AdminResult,
  AdminTxStore,
  MaxAccountResult,
  MemberInfo,
  MoneyAdminResult,
} from "./admin/memberAdmin.types";
import { MemberEconomyService } from "./memberEconomy.service";

export type {
  AddLimitAllResult,
  AdminResult,
  MaxAccountResult,
  MemberInfo,
  MoneyAdminResult,
} from "./admin/memberAdmin.types";

export class MemberAdminService {
  constructor(
    private readonly economyService: AdminEconomyService = new MemberEconomyService(),
    private readonly profileRepo: AdminProfileStore = new GroupMemberProfileRepository(),
    private readonly auditRepo: AdminAuditStore = new TenantAuditRepository(),
    private readonly txRepo: AdminTxStore = new GroupMemberTransactionRepository(),
    private readonly db: AdminDb = prisma,
  ) {}

  async addPoints(groupJid: string, targetJid: string, amount: number): Promise<AdminResult> {
    const profile = await this.economyService.creditPoints({ groupJid, userJid: targetJid, amount, type: "SUPER_OWNER_ADD" });
    await markGroupTaintedForCurrentSeason(groupJid);
    return { targetJid, asset: "Poin", before: profile.pointsBalance - amount, after: profile.pointsBalance };
  }

  async setPoints(groupJid: string, targetJid: string, amount: number): Promise<AdminResult> {
    const before = await this.profileRepo.findByGroupAndUser(groupJid, targetJid);
    const profile = await this.economyService.setPoints({ groupJid, userJid: targetJid, amount });
    await markGroupTaintedForCurrentSeason(groupJid);
    return { targetJid, asset: "Poin", before: before?.pointsBalance ?? 0, after: profile.pointsBalance };
  }

  async addLimit(groupJid: string, targetJid: string, amount: number): Promise<AdminResult> {
    const profile = await this.economyService.creditLimit({ groupJid, userJid: targetJid, amount, type: "SUPER_OWNER_ADD" });
    return { targetJid, asset: "Limit", before: profile.limitBalance - amount, after: profile.limitBalance };
  }

  async setLimit(groupJid: string, targetJid: string, amount: number): Promise<AdminResult> {
    const before = await this.profileRepo.findByGroupAndUser(groupJid, targetJid);
    const initialBefore = before ? before.limitBalance : INITIAL_LIMIT_BALANCE;
    const profile = await this.economyService.setLimit({ groupJid, userJid: targetJid, amount });
    return { targetJid, asset: "Limit", before: initialBefore, after: profile.limitBalance };
  }

  async resolveTargetTenant(groupJidOrCode: string): Promise<TenantGroup | null> {
    const tenantGroupRepo = new TenantGroupRepository();
    return groupJidOrCode.endsWith("@g.us")
      ? tenantGroupRepo.findByGroupJid(groupJidOrCode)
      : tenantGroupRepo.findByTenantCode(groupJidOrCode);
  }

  async addLimitAll(groupJid: string, amount: number, actorJid: string): Promise<AddLimitAllResult> {
    return executeAddLimitAll({ profileRepo: this.profileRepo, auditRepo: this.auditRepo }, groupJid, amount, actorJid);
  }

  async addXp(groupJid: string, targetJid: string, amount: number): Promise<AdminResult> {
    const profile = await this.economyService.creditXp({ groupJid, userJid: targetJid, amount, type: "SUPER_OWNER_ADD" });
    await markGroupTaintedForCurrentSeason(groupJid);
    return { targetJid, asset: "XP", before: profile.experience - amount, after: profile.experience };
  }

  async setXp(groupJid: string, targetJid: string, amount: number): Promise<AdminResult> {
    const before = await this.profileRepo.findByGroupAndUser(groupJid, targetJid);
    const profile = await this.economyService.setXp({ groupJid, userJid: targetJid, amount });
    await markGroupTaintedForCurrentSeason(groupJid);
    return { targetJid, asset: "XP", before: before?.experience ?? 0, after: profile.experience };
  }

  async getMemberInfo(groupJid: string, targetJid: string): Promise<MemberInfo | null> {
    const profile = await this.profileRepo.findByGroupAndUser(groupJid, targetJid);
    if (!profile) return null;
    const { resolveRank } = await import("./rank.service");
    return { profile, rank: resolveRank(profile.experience) };
  }

  async addMoney(groupJid: string, targetJid: string, amount: bigint, actorJid?: string): Promise<MoneyAdminResult> {
    const res = await executeAddMoney({ profileRepo: this.profileRepo, txRepo: this.txRepo, db: this.db }, groupJid, targetJid, amount, actorJid);
    await markGroupTaintedForCurrentSeason(groupJid);
    return res;
  }

  async setMoney(groupJid: string, targetJid: string, amount: bigint, actorJid?: string): Promise<MoneyAdminResult> {
    const res = await executeSetMoney({ profileRepo: this.profileRepo, txRepo: this.txRepo, db: this.db }, groupJid, targetJid, amount, actorJid);
    await markGroupTaintedForCurrentSeason(groupJid);
    return res;
  }

  async maxOutMemberAccount(groupJid: string, targetJid: string, actorJid?: string, now: Date = new Date()): Promise<MaxAccountResult> {
    const res = await executeMaxOutMemberAccount(
      { profileRepo: this.profileRepo, txRepo: this.txRepo, auditRepo: this.auditRepo, db: this.db },
      groupJid,
      targetJid,
      actorJid,
      now,
    );
    await markGroupTaintedForCurrentSeason(groupJid, now);
    return res;
  }
}

export const memberAdminService = new MemberAdminService();
