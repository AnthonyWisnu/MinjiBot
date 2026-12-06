import { randomInt } from "node:crypto";
import {
  TenantStatus,
  type GlobalRedeemCode,
  type TenantGroup,
} from "@prisma/client";

import { AppUserError } from "../../errors/appUserError";
import {
  GlobalRedeemCodeRepository,
  parseClaimedJids,
} from "../../repositories/globalRedeemCode.repository";
import { GroupMemberProfileRepository } from "../../repositories/groupMemberProfile.repository";
import { GroupMemberTransactionRepository } from "../../repositories/groupMemberTransaction.repository";
import { prisma } from "../../repositories/prismaClient";
import { TenantGroupRepository } from "../../repositories/tenantGroup.repository";
import { normalizeUserJid } from "../../utils/jid";
import { resolveEffectiveLevel } from "../member/level.service";
import { generateCorrelationId } from "../member/memberEconomy.service";
import { lockMemberProfilesInTx } from "../rpg/economy/concurrencyLock.helper";
import {
  GLOBAL_FAIR_REDEEM_CAPS,
  NON_GLOBAL_REDEEM_CAPS,
  VALID_CRATE_TYPES,
} from "./globalRedeem.catalog";
import { dispatchGlobalRedeemBroadcast } from "./globalRedeemBroadcast.helper";
import {
  applyGlobalRedeemGrantInTx,
  validateGlobalRedeemCaps,
} from "./globalRedeemLedger.helper";
import {
  buildEditedGlobalRedeemPayload,
  type EditGlobalRedeemPatch,
} from "./globalRedeemForm.parser";
import type {
  BroadcastSocketLike,
  CreateGlobalRedeemInput,
  GlobalRedeemBroadcastReport,
  GlobalRedeemCodeStore,
  GlobalRedeemCreationOutcome,
  GlobalRedeemDb,
  GlobalRedeemProfileStore,
  GlobalRedeemResult,
  GlobalRedeemRewards,
  GlobalRedeemScope,
  GlobalRedeemTenantStore,
  GlobalRedeemTxStore,
} from "./globalRedeem.types";

const DEFAULT_RANDOM_INT = (min: number, max: number): number => randomInt(min, max + 1);
const ACTIVE_CACHE_TTL_MS = 30_000;

/** Service untuk manajemen dan klaim kode redeem global / event milik Super Owner. */
export class GlobalRedeemService {
  private readonly activeGroupCache = new Map<string, { at: number; items: GlobalRedeemCode[] }>();
  constructor(
    private readonly redeemRepo: GlobalRedeemCodeStore = new GlobalRedeemCodeRepository(),
    private readonly profileRepo: GlobalRedeemProfileStore = new GroupMemberProfileRepository(),
    private readonly txRepo: GlobalRedeemTxStore = new GroupMemberTransactionRepository(),
    private readonly tenantRepo: GlobalRedeemTenantStore = new TenantGroupRepository(),
    private readonly db: GlobalRedeemDb = prisma,
    private readonly rollInt: (min: number, max: number) => number = DEFAULT_RANDOM_INT,
  ) {}

  async createEventCode(input: CreateGlobalRedeemInput): Promise<GlobalRedeemCreationOutcome> {
    const now = input.now ?? new Date();
    const code = input.code.trim().toUpperCase();
    const actor = normalizeUserJid(input.createdBy);
    let targetGroup: TenantGroup | null = null;

    if (input.scope === "GROUP") {
      const tenantCode = (input.targetTenantCode ?? "").trim().toUpperCase();
      targetGroup = tenantCode ? await this.tenantRepo.findByTenantCode(tenantCode) : null;
      if (!targetGroup || targetGroup.status === TenantStatus.REMOVED) {
        throw new AppUserError(`Tenant dengan kode "${tenantCode}" tidak ditemukan.`);
      }
      if (targetGroup.status !== TenantStatus.ACTIVE || targetGroup.isBlocked) {
        throw new AppUserError(`Grup "${targetGroup.tenantCode}" sedang tidak aktif atau diblokir.`);
      }
    }

    const useNonGlobalCaps =
      input.scope === "NON_GLOBAL" || Boolean(targetGroup?.excludedFromGlobal);
    const caps = useNonGlobalCaps ? NON_GLOBAL_REDEEM_CAPS : GLOBAL_FAIR_REDEEM_CAPS;
    validateGlobalRedeemCaps(input, caps, useNonGlobalCaps);

    const existing = await this.redeemRepo.findByCode(code);
    if (existing) {
      throw new AppUserError(`Kode event "${code}" sudah pernah dibuat sebelumnya.`);
    }

    const expiresAt =
      input.durationMs !== null ? new Date(now.getTime() + input.durationMs) : null;
    const cratesPayload: Record<string, number> = {};
    for (const crate of VALID_CRATE_TYPES) {
      const qty = input.rewards.crates[crate] ?? 0;
      if (qty > 0) cratesPayload[crate] = qty;
    }

    const record = await this.redeemRepo.create({
      code,
      scope: input.scope,
      targetGroupJid: targetGroup?.groupJid ?? null,
      targetTenantCode: targetGroup?.tenantCode ?? null,
      rewardLimit: input.rewards.limit,
      rewardMoney: input.rewards.money,
      rewardPoints: input.rewards.points,
      rewardXp: input.rewards.xp,
      rewardCrates: cratesPayload,
      rewardItems: input.rewards.items,
      isMystery: input.isMystery,
      minLevel: input.minLevel,
      maxClaims: input.maxClaims,
      createdBy: actor || input.createdBy,
      expiresAt,
      createdAt: now,
    });
    this.activeGroupCache.clear();

    return {
      record,
      rewards: input.rewards,
      autoBroadcast: input.autoBroadcast,
      useHidetag: input.useHidetag,
    };
  }

  async resolveBroadcastTargetGroups(
    record: GlobalRedeemCode,
    now = new Date(),
  ): Promise<TenantGroup[]> {
    if (record.scope === "GROUP" && record.targetGroupJid) {
      const target = await this.tenantRepo.findByGroupJid(record.targetGroupJid);
      if (target?.status !== TenantStatus.ACTIVE || target.isBlocked) return [];
      if (target.expiresAt && target.expiresAt.getTime() <= now.getTime()) return [];
      return [target];
    }

    const activeGroups = await this.tenantRepo.listActive(now);
    if (record.scope === "NON_GLOBAL") {
      return activeGroups.filter((g) => g.excludedFromGlobal);
    }
    return activeGroups;
  }

  async broadcastEventCode(input: {
    socket: BroadcastSocketLike;
    code: string;
    useHidetag?: boolean;
    delayMs?: number;
    sleepFn?: (ms: number) => Promise<void>;
    now?: Date;
  }): Promise<GlobalRedeemBroadcastReport> {
    const now = input.now ?? new Date();
    const cleanCode = input.code.trim().toUpperCase();
    const record = await this.redeemRepo.findByCode(cleanCode);
    if (!record) throw new AppUserError(`Kode redeem event "${cleanCode}" tidak ditemukan.`);
    if (!record.isActive) throw new AppUserError(`Kode event "${cleanCode}" sudah dinonaktifkan.`);
    if (record.expiresAt && record.expiresAt.getTime() <= now.getTime()) {
      throw new AppUserError(`Kode event "${cleanCode}" sudah kedaluwarsa.`);
    }
    if (record.claimedCount >= record.maxClaims) {
      throw new AppUserError(`Kuota klaim untuk kode event "${cleanCode}" sudah habis.`);
    }

    const targetGroups = await this.resolveBroadcastTargetGroups(record, now);
    if (targetGroups.length === 0) {
      throw new AppUserError("Tidak ada grup aktif yang sesuai dengan target kode ini.");
    }

    return dispatchGlobalRedeemBroadcast({
      socket: input.socket,
      record,
      targetGroups,
      useHidetag: input.useHidetag ?? false,
      delayMs: input.delayMs,
      sleepFn: input.sleepFn,
      now,
    });
  }

  async redeemCode(
    groupJid: string,
    userJid: string,
    rawCode: string,
    options: { candidateJids?: readonly string[]; now?: Date } = {},
  ): Promise<GlobalRedeemResult> {
    const code = rawCode.trim().toUpperCase();
    if (!code) throw new AppUserError("Masukkan kode redeem. Contoh: .redeem SULTAN2026");

    const now = options.now ?? new Date();
    const normUser = normalizeUserJid(userJid);
    const candidateJids = Array.from(
      new Set([normUser, ...(options.candidateJids ?? []).map((j) => normalizeUserJid(j))].filter(Boolean)),
    );
    const tenant = await this.tenantRepo.findByGroupJid(groupJid);
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await this.redeemRepo.lockByCode?.(tx, code);
      const record = await this.redeemRepo.findByCode(code, tx);
      if (!record) throw new AppUserError(`Kode redeem "${code}" tidak ditemukan.`);
      if (!record.isActive) throw new AppUserError(`Kode redeem "${code}" sudah dinonaktifkan oleh Super Owner.`);
      if (record.expiresAt && record.expiresAt.getTime() <= now.getTime()) {
        throw new AppUserError(`Kode redeem "${code}" sudah kedaluwarsa.`);
      }
      if (record.scope === "GROUP" && record.targetGroupJid !== groupJid) {
        throw new AppUserError(
          `Kode redeem "${code}" hanya berlaku khusus untuk grup target (${record.targetTenantCode ?? "lain"}).`,
        );
      }
      if (record.scope === "NON_GLOBAL" && !tenant?.excludedFromGlobal) {
        throw new AppUserError(`Kode redeem "${code}" hanya berlaku di grup non-global.`);
      }

      const existingClaimed = parseClaimedJids(record.claimedByJids);
      const claimedSet = new Set(existingClaimed.map((j) => normalizeUserJid(j)).filter(Boolean));
      if (candidateJids.some((jid) => claimedSet.has(jid))) {
        throw new AppUserError(`Akun ini sudah pernah mengklaim kode "${code}".`);
      }
      if (record.claimedCount >= record.maxClaims) {
        throw new AppUserError(`Kuota klaim untuk kode "${code}" sudah habis.`);
      }

      await lockMemberProfilesInTx(tx, groupJid, normUser);
      const profile = await this.profileRepo.findOrCreate(groupJid, normUser, tx);
      const effectiveLevel = resolveEffectiveLevel(profile);
      if (record.minLevel > 0 && effectiveLevel < record.minLevel) {
        throw new AppUserError(
          `Kode "${code}" memerlukan minimal *Lv.${String(record.minLevel)}* (levelmu saat ini: Lv.${String(effectiveLevel)}).`,
        );
      }

      const nextClaimed = Array.from(new Set([...existingClaimed, ...candidateJids]));
      const grant = await applyGlobalRedeemGrantInTx({
        tx,
        txRepo: this.txRepo,
        record,
        profile,
        nextClaimedJids: nextClaimed,
        recordClaim: () => this.redeemRepo.recordClaim(record.id, nextClaimed, tx),
        rollInt: this.rollInt,
        correlationId,
        now,
      });

      const result: GlobalRedeemResult = {
        code,
        scope: record.scope as GlobalRedeemScope,
        rewards: grant.granted,
        mysteryTierLabel: grant.mysteryTierLabel,
        claimsUsed: grant.claimsUsed,
        maxClaims: record.maxClaims,
        currentLimit: grant.settledProfile.limitBalance,
        currentMoney: grant.settledProfile.moneyBalance,
        currentPoints: grant.settledProfile.pointsBalance,
        currentXp: grant.settledProfile.experience,
        currentLevel: resolveEffectiveLevel(grant.settledProfile),
      };
      this.activeGroupCache.clear();
      return result;
    });
  }

  async editEventCode(
    patch: EditGlobalRedeemPatch,
    now = new Date(),
  ): Promise<{ record: GlobalRedeemCode; rewards: GlobalRedeemRewards }> {
    const code = patch.code.trim().toUpperCase();
    const existing = await this.redeemRepo.findByCode(code);
    if (!existing) throw new AppUserError(`Kode event "${code}" tidak ditemukan.`);
    if (!this.redeemRepo.updateById) throw new AppUserError("Penyimpanan edit kode belum tersedia.");
    const effectiveScope = patch.scope ?? existing.scope;
    let targetGroup: TenantGroup | null = null;
    if (effectiveScope === "GROUP") {
      const tCode = (patch.targetTenantCode ?? existing.targetTenantCode ?? "").trim().toUpperCase();
      targetGroup = tCode
        ? await this.tenantRepo.findByTenantCode(tCode)
        : existing.targetGroupJid ? await this.tenantRepo.findByGroupJid(existing.targetGroupJid) : null;
      if (targetGroup?.status !== TenantStatus.ACTIVE || targetGroup.isBlocked) {
        throw new AppUserError("Grup target tidak aktif atau tidak ditemukan.");
      }
    }
    const { updateData, mergedRewards } = buildEditedGlobalRedeemPayload({ existing, patch, targetGroup, now });
    const record = await this.redeemRepo.updateById(existing.id, updateData);
    this.activeGroupCache.clear();
    return { record, rewards: mergedRewards };
  }

  async listCachedActiveCodesForGroup(groupJid: string, now = new Date()): Promise<GlobalRedeemCode[]> {
    const cached = this.activeGroupCache.get(groupJid);
    if (cached && now.getTime() - cached.at < ACTIVE_CACHE_TTL_MS) {
      return cached.items.filter(
        (r) => r.isActive && r.claimedCount < r.maxClaims && (!r.expiresAt || r.expiresAt.getTime() > now.getTime()),
      );
    }
    const fresh = await this.listActiveCodesForGroup(groupJid, now, 6);
    if (this.activeGroupCache.size >= 100) this.activeGroupCache.clear();
    this.activeGroupCache.set(groupJid, { at: now.getTime(), items: fresh });
    return fresh;
  }

  listCodes(limit = 15): Promise<GlobalRedeemCode[]> {
    return this.redeemRepo.listRecent(limit);
  }

  async listActiveCodesForGroup(
    groupJid: string,
    now = new Date(),
    limit = 8,
  ): Promise<GlobalRedeemCode[]> {
    const tenant = await this.tenantRepo.findByGroupJid(groupJid);
    const records = await this.redeemRepo.listActiveForGroup(
      groupJid,
      Boolean(tenant?.excludedFromGlobal),
      now,
      limit,
    );
    return records.filter((r) => r.claimedCount < r.maxClaims);
  }

  async getCodeInfo(rawCode: string): Promise<GlobalRedeemCode> {
    const code = rawCode.trim().toUpperCase();
    const record = await this.redeemRepo.findByCode(code);
    if (!record) {
      throw new AppUserError(`Kode event "${code}" tidak ditemukan.`);
    }
    return record;
  }

  async deactivateCode(rawCode: string): Promise<GlobalRedeemCode> {
    const code = rawCode.trim().toUpperCase();
    const updated = await this.redeemRepo.deactivateByCode(code);
    if (!updated) {
      throw new AppUserError(`Kode event "${code}" tidak ditemukan.`);
    }
    this.activeGroupCache.clear();
    return updated;
  }
}

export const globalRedeemService = new GlobalRedeemService();
