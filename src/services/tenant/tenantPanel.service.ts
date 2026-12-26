import type { WASocket } from "@whiskeysockets/baileys";
import type { TenantGroup } from "@prisma/client";

import { AppUserError } from "../../errors/appUserError";
import { TenantAdminRepository } from "../../repositories/tenantAdmin.repository";
import { TenantFeatureRepository } from "../../repositories/tenantFeature.repository";
import { TenantGroupRepository } from "../../repositories/tenantGroup.repository";
import { TenantGroupSettingRepository } from "../../repositories/tenantGroupSetting.repository";
import { tenantOwnerSessionService } from "./tenantOwnerSession.service";
import type { CommandContext } from "../../types/command";
import { formatRemainingDuration } from "../../utils/currency";
import { uiBullet, uiHeader, uiSection } from "../../utils/mobileUi";
import {
  extractContactCandidateJids,
  getBotCanonicalJids,
  normalizeUserJid,
} from "../../utils/jid";

const WIB_TIMEZONE = "Asia/Jakarta";

export interface PanelResult {
  message: string;
  mentions: string[];
}

export class TenantPanelService {
  constructor(
    private readonly tenantGroupRepo: TenantGroupRepository = new TenantGroupRepository(),
    private readonly tenantAdminRepo: TenantAdminRepository = new TenantAdminRepository(),
    private readonly tenantFeatureRepo: TenantFeatureRepository = new TenantFeatureRepository(),
    private readonly groupSettingRepo: TenantGroupSettingRepository = new TenantGroupSettingRepository(),
  ) {}

  async renderPanel(context: CommandContext): Promise<PanelResult> {
    const tenantGroup = await this.resolveTenantGroup(context);
    const mentions: string[] = [];

    // 1. Feature & Group Settings
    const feature = await this.tenantFeatureRepo.ensureForGroup(tenantGroup.groupJid);
    const groupSetting = await this.groupSettingRepo.ensureForGroup(tenantGroup.groupJid);

    // 2. Admins
    const tenantAdmins = await this.tenantAdminRepo.listByGroupJid(tenantGroup.groupJid);
    if (tenantGroup.ownerJid) {
      mentions.push(normalizeUserJid(tenantGroup.ownerJid));
    }
    for (const admin of tenantAdmins) {
      mentions.push(normalizeUserJid(admin.userJid));
    }

    // 3. Bot Admin Status
    let botAdminStatus = "Chat Pribadi";
    if (context.isGroup && context.chatJid === tenantGroup.groupJid) {
      const isBotAdmin = await this.checkBotIsAdmin(context.socket, context.chatJid);
      botAdminStatus = isBotAdmin ? "Admin Grup (Aktif)" : "Bukan Admin";
    }

    // 4. Expiry / Active Days
    const expiryInfo = this.formatExpiryInfo(tenantGroup);

    // 5. Build Panel Text
    const lines = [
      uiHeader("PANEL PENGATURAN GRUP"),
      `*${tenantGroup.name ?? "Tanpa Nama"}*`,
      "",
      uiSection("Informasi Layanan"),
      uiBullet(`Kode Grup: *${tenantGroup.tenantCode}*`),
      uiBullet(`Status: *${this.formatStatusBadge(tenantGroup.status)}*`),
      uiBullet(`Masa Aktif: ${expiryInfo}`),
      uiBullet(`Status Bot: ${botAdminStatus}`),
      "",
      uiSection("Tim Pengelola"),
      uiBullet(
        `Pemilik: ${tenantGroup.ownerJid ? `@${tenantGroup.ownerJid.split("@")[0] ?? ""}` : "-"}`,
      ),
      uiBullet(`Admin: ${this.formatAdminList(tenantAdmins.map((a) => a.userJid))}`),
      "",
      uiSection("Moderasi & Keamanan"),
      uiBullet(
        `Anti-Link: *${this.fmtBool(feature.antiLinkEnabled)}* (Kick: ${this.fmtBool(groupSetting.antiLinkAutoKick)})`,
      ),
      uiBullet(
        `Anti-Spam: *${this.fmtBool(feature.antiSpamEnabled)}* (${this.formatAntiSpamModeLabel(groupSetting.antiSpamMode)})`,
      ),
      uiBullet(`Anti-Delete: *${this.fmtBool(feature.antiDeleteEnabled)}*`),
      uiBullet(
        `Anti-Raid: *${this.fmtBool(feature.antiRaidEnabled)}* (${String(groupSetting.antiRaidThreshold)}/${String(groupSetting.antiRaidWindowSec)}dtk)`,
      ),
      uiBullet(
        `Peringatan: Maks *${String(groupSetting.warnThreshold)}x* (${this.formatWarnActionLabel(groupSetting.warnAction)})`,
      ),
      "",
      uiSection("Notifikasi"),
      uiBullet(`Welcome: *${this.fmtBool(feature.welcomeEnabled)}*`),
      uiBullet(`Goodbye: *${this.fmtBool(feature.goodbyeEnabled)}*`),
      uiBullet(`Info BMKG: *${this.fmtBool(feature.bmkgEnabled)}*`),
      "",
      uiSection("Utilitas & Fitur"),
      uiBullet(`Game & Kuis: *${this.fmtBool(feature.gameEnabled)}*`),
      uiBullet(`Downloader: *${this.fmtBool(feature.downloaderEnabled)}*`),
      uiBullet(`Foto HD: *${this.fmtBool(feature.hdEnabled)}*`),
      uiBullet(`Pengingat: *${this.fmtBool(feature.reminderEnabled)}*`),
      uiBullet(`Pengumuman: *${this.fmtBool(feature.tagAllEnabled)}*`),
      "",
      uiSection("Panduan Kontrol Cepat"),
      uiBullet("*.feature <fitur> <on|off>*"),
      uiBullet("*.setwelcome* · *.setgoodbye* <teks>"),
      uiBullet("*.setwarn <1-10>* · *.antiraid setting*"),
      uiBullet("*.bmkg <on|off|provinsi>*"),
      uiBullet("*.grup <buka|tutup>*"),
    ];

    return {
      message: lines.join("\n"),
      mentions: [...new Set(mentions)],
    };
  }

  private async resolveTenantGroup(context: CommandContext): Promise<TenantGroup> {
    this.assertCanAccessPanel(context);

    if (context.isGroup) {
      const group = await this.tenantGroupRepo.findByGroupJid(context.chatJid);
      if (!group) {
        throw new AppUserError("Grup ini belum terdaftar sebagai grup aktif MinjiBot.");
      }
      return group;
    }

    // Private chat: resolve selected or owned tenant
    const session = await tenantOwnerSessionService.getCurrentTenant(context.senderUserJid);
    if (session.tenantGroup) {
      return session.tenantGroup;
    }

    const owned = await tenantOwnerSessionService.listOwnedTenants(context.senderUserJid);
    if (owned.length > 0 && owned[0]) {
      return owned[0];
    }

    throw new AppUserError(
      "Belum ada grup aktif yang dipilih. Gunakan *.mytenant* lalu *.usetenant <kode>*.",
    );
  }

  private assertCanAccessPanel(context: CommandContext): void {
    if (
      context.role !== "SUPER_OWNER" &&
      context.role !== "TENANT_OWNER" &&
      context.role !== "TENANT_ADMIN"
    ) {
      throw new AppUserError(
        "Panel ini hanya dapat diakses oleh Admin Grup atau Pemilik Grup.",
      );
    }
  }

  private async checkBotIsAdmin(socket: WASocket, groupJid: string): Promise<boolean> {
    try {
      const metadata = await socket.groupMetadata(groupJid);
      const botJids = getBotCanonicalJids(socket);
      if (botJids.size === 0) return false;

      return metadata.participants.some(
        (p) => Boolean(p.admin) && extractContactCandidateJids(p).some((c) => botJids.has(c)),
      );
    } catch {
      return false;
    }
  }

  private formatExpiryInfo(tenantGroup: TenantGroup): string {
    if (!tenantGroup.expiresAt) {
      return "Permanen (Tanpa batas)";
    }

    const now = Date.now();
    const expiryTime = tenantGroup.expiresAt.getTime();
    const diffDays = Math.ceil((expiryTime - now) / (1000 * 60 * 60 * 24));
    const expiryFormatted = formatDateTimeWib(tenantGroup.expiresAt);

    if (diffDays <= 0) {
      return `Kadaluarsa (${expiryFormatted})`;
    }

    const remLabel = formatRemainingDuration(Math.max(0, expiryTime - now));
    return `${String(diffDays)} hari lagi (${remLabel} | ${expiryFormatted})`;
  }

  private formatStatusBadge(status: string): string {
    switch (status) {
      case "ACTIVE":
        return "Aktif";
      case "PENDING":
        return "Menunggu Aktivasi";
      case "EXPIRED":
        return "Masa Aktif Habis";
      case "BLOCKED":
        return "Diblokir";
      default:
        return status;
    }
  }

  private formatAntiSpamModeLabel(mode: string): string {
    switch (mode) {
      case "SOFT":
        return "Hapus Pesan";
      case "STRICT":
        return "Hapus & Keluarkan";
      default:
        return "Peringatan";
    }
  }

  private formatWarnActionLabel(action: string): string {
    return action === "KICK" ? "Keluarkan Otomatis" : "Peringatan Saja";
  }

  private formatAdminList(adminJids: string[]): string {
    if (adminJids.length === 0) return "Belum ada admin pengelola";
    return adminJids.map((jid) => `@${jid.split("@")[0] ?? ""}`).join(", ");
  }

  private fmtBool(val: boolean): string {
    return val ? "ON" : "OFF";
  }
}

function formatDateTimeWib(date: Date): string {
  const formatted = new Intl.DateTimeFormat("id-ID", {
    timeZone: WIB_TIMEZONE,
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);

  return formatted;
}

export const tenantPanelService = new TenantPanelService();
