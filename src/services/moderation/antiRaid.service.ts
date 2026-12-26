import type { WASocket } from "@whiskeysockets/baileys";

import { logger } from "../../config/logger";
import { AppUserError } from "../../errors/appUserError";
import { roleGuard } from "../../guards/roleGuard";
import { TenantFeatureRepository } from "../../repositories/tenantFeature.repository";
import { TenantGroupRepository } from "../../repositories/tenantGroup.repository";
import { TenantGroupSettingRepository } from "../../repositories/tenantGroupSetting.repository";
import type { CommandContext } from "../../types/command";
import {
  getBotCanonicalJids,
  normalizeUserJid,
  type ParticipantOrContactLike,
} from "../../utils/jid";
import { uiBoldField, uiBullet, uiField, uiHeader, uiSection } from "../../utils/mobileUi";
import { identityResolverService } from "../identity/identityResolver.service";
import { tenantFeatureService } from "../tenant/tenantFeature.service";

export class AntiRaidService {
  private readonly joinTimestampsByGroup = new Map<string, number[]>();
  private readonly lastLockdownByGroup = new Map<string, number>();

  private static readonly MAX_MAP_SIZE = 1_000;
  private static readonly LOCKDOWN_COOLDOWN_MS = 60_000; // 1 menit anti spam alert lockdown

  constructor(
    private readonly tenantGroupRepo: TenantGroupRepository = new TenantGroupRepository(),
    private readonly tenantFeatureRepo: TenantFeatureRepository = new TenantFeatureRepository(),
    private readonly groupSettingRepo: TenantGroupSettingRepository = new TenantGroupSettingRepository(),
  ) {}

  async handleParticipantsJoin(
    socket: WASocket,
    update: {
      id: string;
      action: string;
      participants: readonly (string | ParticipantOrContactLike)[];
      author?: string;
    },
  ): Promise<boolean> {
    if (update.action !== "add" || !update.participants.length) {
      return false;
    }

    const groupJid = update.id;
    const tenantGroup = await this.tenantGroupRepo.findByGroupJid(groupJid);
    if (
      tenantGroup?.status !== "ACTIVE" ||
      tenantGroup.isBlocked ||
      (tenantGroup.expiresAt && tenantGroup.expiresAt.getTime() <= Date.now())
    ) {
      return false;
    }

    const feature = await this.tenantFeatureRepo.findByGroupJid(groupJid);
    if (!feature?.antiRaidEnabled) {
      return false;
    }

    // If an author added the participants, verify if author is immune (bot, super owner, tenant owner, group admin)
    if (update.author) {
      const authorJid = normalizeUserJid(update.author);
      const botJids = getBotCanonicalJids(socket);
      const isBotOrOwner =
        botJids.has(authorJid) ||
        roleGuard.isSuperOwner(authorJid) ||
        (tenantGroup.ownerJid !== null && authorJid === normalizeUserJid(tenantGroup.ownerJid));

      if (isBotOrOwner) {
        return false;
      }

      const isGroupAdmin = await identityResolverService.isGroupAdmin(socket, groupJid, authorJid);
      if (isGroupAdmin) {
        return false;
      }
    }

    const now = Date.now();
    const lastLockdown = this.lastLockdownByGroup.get(groupJid) ?? 0;
    if (now - lastLockdown < AntiRaidService.LOCKDOWN_COOLDOWN_MS) {
      return false;
    }

    const settings = await this.groupSettingRepo.ensureForGroup(groupJid);
    const threshold = settings.antiRaidThreshold;
    const windowMs = settings.antiRaidWindowSec * 1_000;

    this.pruneStaleRecords();

    const existing = this.joinTimestampsByGroup.get(groupJid) ?? [];
    const validTimestamps = existing.filter((t) => now - t <= windowMs);

    update.participants.forEach(() => {
      validTimestamps.push(now);
    });

    this.joinTimestampsByGroup.set(groupJid, validTimestamps);

    if (validTimestamps.length >= threshold) {
      this.lastLockdownByGroup.set(groupJid, now);
      this.joinTimestampsByGroup.delete(groupJid);

      logger.warn(
        {
          groupJid,
          count: validTimestamps.length,
          threshold,
          windowSec: settings.antiRaidWindowSec,
        },
        "Anti-Raid triggered: Surge member baru terdeteksi! Mengaktifkan emergency lockdown.",
      );

      await this.triggerEmergencyLockdown(
        socket,
        groupJid,
        tenantGroup.ownerJid,
        validTimestamps.length,
        settings.antiRaidWindowSec,
      );
      return true;
    }

    return false;
  }

  private async triggerEmergencyLockdown(
    socket: WASocket,
    groupJid: string,
    ownerJid: string | null,
    joinCount: number,
    windowSec: number,
  ): Promise<void> {
    // 1. Lock group to announcement
    try {
      await socket.groupSettingUpdate(groupJid, "announcement");
    } catch (error: unknown) {
      logger.error({ error, groupJid }, "Gagal mengunci grup saat Anti-Raid lockdown");
    }

    // 2. Revoke invite link
    try {
      await socket.groupRevokeInvite(groupJid);
    } catch (error: unknown) {
      logger.warn({ error, groupJid }, "Gagal mencabut invite link saat Anti-Raid lockdown");
    }

    // 3. Resolve admins & tenant owner for mention
    let mentions: string[] = [];
    try {
      const metadata = await socket.groupMetadata(groupJid);
      const adminJids = metadata.participants
        .filter((p) => Boolean(p.admin))
        .map((p) => normalizeUserJid(p.id));

      if (ownerJid) {
        adminJids.push(normalizeUserJid(ownerJid));
      }

      mentions = [...new Set(adminJids)];
    } catch (error: unknown) {
      logger.warn(
        { error, groupJid },
        "Gagal mengambil metadata grup untuk mention Anti-Raid alert",
      );
    }

    // 4. Send alert message
    const message = [
      uiHeader("DARURAT ANTI-RAID"),
      `Terdeteksi serbuan *${String(joinCount)} anggota baru* dalam *${String(windowSec)} detik*.`,
      "Pertahanan darurat diaktifkan untuk melindungi grup.",
      "",
      uiField("Status Grup", "Ditutup sementara (khusus admin)"),
      uiField("Tautan Undangan", "Dicabut dan diperbarui otomatis"),
      "",
      "Admin grup, silakan periksa anggota baru lalu ketik *.grup buka* jika situasi sudah aman.",
    ].join("\n");

    try {
      await socket.sendMessage(groupJid, {
        text: message,
        mentions,
      });
    } catch (error: unknown) {
      logger.error({ error, groupJid }, "Gagal mengirim pesan Anti-Raid alert");
    }
  }

  async toggleAntiRaid(context: CommandContext, enabled: boolean): Promise<string> {
    this.assertGroup(context);
    this.assertCanManage(context);

    await this.tenantFeatureRepo.ensureForGroup(context.chatJid);
    await this.tenantFeatureRepo.update(context.chatJid, {
      antiRaidEnabled: enabled,
    });
    tenantFeatureService.invalidateCache(context.chatJid);

    return [
      uiHeader("ANTI-RAID DIPERBARUI"),
      uiBoldField("Status", enabled ? "Aktif" : "Nonaktif"),
    ].join("\n");
  }

  async configureSettings(
    context: CommandContext,
    threshold: number,
    windowSec: number,
  ): Promise<string> {
    this.assertGroup(context);
    this.assertCanManage(context);

    if (Number.isNaN(threshold) || threshold < 2 || threshold > 50) {
      throw new AppUserError("Threshold serbuan harus berupa angka antara 2 sampai 50.");
    }

    if (Number.isNaN(windowSec) || windowSec < 3 || windowSec > 120) {
      throw new AppUserError("Rentang waktu (detik) harus berupa angka antara 3 sampai 120 detik.");
    }

    await this.groupSettingRepo.ensureForGroup(context.chatJid);
    await this.groupSettingRepo.update(context.chatJid, {
      antiRaidThreshold: threshold,
      antiRaidWindowSec: windowSec,
    });

    return [
      uiHeader("ANTI-RAID DIPERBARUI"),
      uiBullet(uiBoldField("Batas Serbuan", `${String(threshold)} anggota`)),
      uiBullet(uiBoldField("Rentang Waktu", `${String(windowSec)} detik`)),
    ].join("\n");
  }

  async getStatus(context: CommandContext): Promise<string> {
    this.assertGroup(context);

    const feature = await this.tenantFeatureRepo.findByGroupJid(context.chatJid);
    const settings = await this.groupSettingRepo.ensureForGroup(context.chatJid);
    const isEnabled = feature ? feature.antiRaidEnabled : true;

    return [
      uiHeader("STATUS ANTI-RAID"),
      uiBoldField("Status", isEnabled ? "Aktif" : "Nonaktif"),
      uiBoldField("Batas Serbuan", `${String(settings.antiRaidThreshold)} anggota`),
      uiBoldField("Rentang Waktu", `${String(settings.antiRaidWindowSec)} detik`),
      "",
      uiSection("Aksi Otomatis Saat Terpicu"),
      "1. Grup dikunci sementara (khusus admin).",
      "2. Tautan undangan grup dicabut dan direset.",
      "3. Peringatan darurat dikirim ke semua admin.",
    ].join("\n");
  }

  async setGroupMode(context: CommandContext, mode: "open" | "close"): Promise<string> {
    this.assertGroup(context);
    this.assertCanManage(context);

    const isBotAdmin = await identityResolverService.isBotGroupAdmin(
      context.socket,
      context.chatJid,
    );
    if (!isBotAdmin) {
      throw new AppUserError("Bot harus menjadi admin grup untuk mengubah setelan ini.");
    }

    const setting = mode === "open" ? "not_announcement" : "announcement";
    await context.socket.groupSettingUpdate(context.chatJid, setting);

    return mode === "open"
      ? [
          uiHeader("GRUP DIBUKA"),
          "Seluruh anggota sekarang dapat mengirim pesan di grup.",
        ].join("\n")
      : [
          uiHeader("GRUP DITUTUP"),
          "Hanya admin grup yang dapat mengirim pesan untuk sementara.",
        ].join("\n");
  }

  private assertGroup(context: CommandContext): void {
    if (!context.isGroup) {
      throw new AppUserError("Perintah ini hanya dapat digunakan di dalam grup.");
    }
  }

  private assertCanManage(context: CommandContext): void {
    if (
      context.role !== "SUPER_OWNER" &&
      context.role !== "TENANT_OWNER" &&
      context.role !== "TENANT_ADMIN"
    ) {
      throw new AppUserError("Hanya pemilik grup atau admin grup yang dapat mengatur setelan ini.");
    }
  }

  private pruneStaleRecords(): void {
    if (this.joinTimestampsByGroup.size <= AntiRaidService.MAX_MAP_SIZE) {
      return;
    }

    const now = Date.now();
    for (const [groupJid, timestamps] of this.joinTimestampsByGroup.entries()) {
      const valid = timestamps.filter((t) => now - t <= 60_000);
      if (valid.length === 0) {
        this.joinTimestampsByGroup.delete(groupJid);
      } else {
        this.joinTimestampsByGroup.set(groupJid, valid);
      }
    }

    for (const [groupJid, lockdownTime] of this.lastLockdownByGroup.entries()) {
      if (now - lockdownTime > 300_000) {
        this.lastLockdownByGroup.delete(groupJid);
      }
    }
  }
}

export const antiRaidService = new AntiRaidService();
