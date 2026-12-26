import { TenantAuditAction, type TenantFeatureSetting, type TenantGroup } from "@prisma/client";

import { AppUserError } from "../../errors/appUserError";
import { prisma } from "../../repositories/prismaClient";
import { TenantAuditRepository } from "../../repositories/tenantAudit.repository";
import { TenantFeatureRepository } from "../../repositories/tenantFeature.repository";
import { tenantRuntimeCacheService } from "./tenantRuntimeCache.service";
import { tenantGuard } from "../../guards/tenantGuard";
import { tenantOwnerSessionService } from "./tenantOwnerSession.service";
import type { Role } from "../../types/role";
import type { TenantFeatureKey } from "../../types/feature";

const FEATURE_SETTING_FIELD = {
  downloader: "downloaderEnabled",
  hd: "hdEnabled",
  game: "gameEnabled",
  welcome: "welcomeEnabled",
  antilink: "antiLinkEnabled",
  antispam: "antiSpamEnabled",
  reminder: "reminderEnabled",
  tagall: "tagAllEnabled",
  antidelete: "antiDeleteEnabled",
  goodbye: "goodbyeEnabled",
  antiraid: "antiRaidEnabled",
  bmkg: "bmkgEnabled",
} as const satisfies Record<TenantFeatureKey, keyof TenantFeatureSetting>;

export interface UpdateTenantFeatureInput {
  actorJid: string;
  actorRole: Role;
  tenantGroup: TenantGroup;
  feature: TenantFeatureKey;
  enabled: boolean;
}

export interface ResolveFeatureTenantInput {
  actorJid: string;
  actorRole: Role;
  tenantGroup?: TenantGroup;
  isGroup: boolean;
}

export class TenantFeatureService {
  private readonly settingCache = new Map<
    string,
    { setting: TenantFeatureSetting; cachedAt: number }
  >();
  private static readonly CACHE_TTL_MS = 20_000; // 20 detik

  constructor(private readonly tenantFeatureRepository = new TenantFeatureRepository()) {}

  invalidateCache(groupJid: string): void {
    this.settingCache.delete(groupJid);
    tenantRuntimeCacheService.invalidate(groupJid);
  }

  async getFeatureSetting(groupJid: string): Promise<TenantFeatureSetting> {
    const cached = this.settingCache.get(groupJid);
    const now = Date.now();
    if (cached && now - cached.cachedAt < TenantFeatureService.CACHE_TTL_MS) {
      return cached.setting;
    }

    const setting = await this.tenantFeatureRepository.ensureForGroup(groupJid);
    this.settingCache.set(groupJid, { setting, cachedAt: now });
    return setting;
  }

  async isFeatureEnabled(groupJid: string, feature: TenantFeatureKey): Promise<boolean> {
    const setting = await this.getFeatureSetting(groupJid);
    const field = FEATURE_SETTING_FIELD[feature];

    return setting[field];
  }

  async updateFeature(input: UpdateTenantFeatureInput): Promise<TenantFeatureSetting> {
    this.assertCanManageFeature(input.actorRole);

    if (input.actorRole === "TENANT_OWNER" && input.tenantGroup.ownerJid !== input.actorJid) {
      throw new AppUserError("Kamu tidak dapat mengubah pengaturan grup milik pemilik lain.");
    }

    this.invalidateCache(input.tenantGroup.groupJid);
    tenantGuard.invalidateCache(input.tenantGroup.groupJid);

    return prisma.$transaction(async (tx) => {
      const tenantFeatureRepository = new TenantFeatureRepository(tx);
      const tenantAuditRepository = new TenantAuditRepository(tx);
      const field = FEATURE_SETTING_FIELD[input.feature];
      const setting = await tenantFeatureRepository.ensureForGroup(input.tenantGroup.groupJid);
      const updatedSetting = await tenantFeatureRepository.update(input.tenantGroup.groupJid, {
        [field]: input.enabled,
      });

      if (setting[field] !== input.enabled) {
        await tenantAuditRepository.create({
          groupJid: input.tenantGroup.groupJid,
          actorJid: input.actorJid,
          action: TenantAuditAction.FEATURE_UPDATED,
          metadata: {
            feature: input.feature,
            enabled: input.enabled,
            tenantCode: input.tenantGroup.tenantCode,
          },
        });
      }

      return updatedSetting;
    });
  }

  async resolveManagedTenant(input: ResolveFeatureTenantInput): Promise<TenantGroup> {
    if (input.isGroup) {
      if (!input.tenantGroup) {
        throw new AppUserError("Grup ini belum terdaftar sebagai grup aktif.");
      }

      this.assertCanManageFeature(input.actorRole);
      return input.tenantGroup;
    }

    if (input.actorRole !== "TENANT_OWNER") {
      throw new AppUserError("Pengaturan dari chat pribadi hanya tersedia untuk Pemilik Grup yang sudah memilih grup aktif.");
    }

    const currentTenant = await tenantOwnerSessionService.getCurrentTenant(input.actorJid);
    if (!currentTenant.tenantGroup) {
      throw new AppUserError(
        currentTenant.expired
          ? "Sesi pemilihan grupmu sudah berakhir. Pilih ulang lewat *.mytenant* lalu *.usetenant <nomor/kode>*."
          : "Pilih grup dulu lewat *.mytenant* lalu *.usetenant <nomor/kode>*.",
      );
    }

    if (
      currentTenant.tenantGroup.status !== "ACTIVE" ||
      currentTenant.tenantGroup.isBlocked ||
      (currentTenant.tenantGroup.expiresAt !== null &&
        currentTenant.tenantGroup.expiresAt.getTime() <= Date.now())
    ) {
      throw new AppUserError("Grup yang dipilih sudah tidak aktif atau masa layanannya habis.");
    }

    return currentTenant.tenantGroup;
  }

  parseFeatureKey(value: string): TenantFeatureKey {
    const normalized = value.trim().toLowerCase();

    if (normalized === "anti-link") {
      return "antilink";
    }

    if (normalized === "anti-spam") {
      return "antispam";
    }

    if (normalized === "tag-all") {
      return "tagall";
    }

    if (normalized === "anti-delete") {
      return "antidelete";
    }

    if (normalized === "anti-raid") {
      return "antiraid";
    }

    if (normalized === "good-bye") {
      return "goodbye";
    }

    if (normalized === "auto-bmkg" || normalized === "autobmkg") {
      return "bmkg";
    }

    if (isTenantFeatureKey(normalized)) {
      return normalized;
    }

    throw new AppUserError("Nama fitur tidak dikenali. Cek daftar fitur yang tersedia lewat *.featuremenu*.");
  }

  parseFeatureEnabled(value: string): boolean {
    const normalized = value.trim().toLowerCase();

    if (normalized === "on" || normalized === "enable" || normalized === "enabled") {
      return true;
    }

    if (normalized === "off" || normalized === "disable" || normalized === "disabled") {
      return false;
    }

    throw new AppUserError("Status fitur harus *on* atau *off*. Contoh: *.feature game on*");
  }

  private assertCanManageFeature(role: Role): void {
    if (role === "SUPER_OWNER" || role === "TENANT_OWNER" || role === "TENANT_ADMIN") {
      return;
    }

    throw new AppUserError("Pengaturan fitur hanya dapat digunakan oleh Admin Grup atau Pemilik Grup.");
  }
}

function isTenantFeatureKey(value: string): value is TenantFeatureKey {
  return [
    "downloader",
    "hd",
    "game",
    "welcome",
    "antilink",
    "antispam",
    "reminder",
    "tagall",
    "antidelete",
    "goodbye",
    "antiraid",
    "bmkg",
  ].includes(value);
}

export const tenantFeatureService = new TenantFeatureService();
