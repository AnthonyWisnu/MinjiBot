import {
  AntiSpamMode,
  TenantAuditAction,
  TenantStatus,
  type TenantFeatureSetting,
  type TenantGroup,
  type TenantGroupSetting,
} from "@prisma/client";
import type { WAMessage, WASocket } from "@whiskeysockets/baileys";

import { logger } from "../../config/logger";
import { AppUserError } from "../../errors/appUserError";
import { moderationGuard, type ModerationContextState, type ModerationGuard } from "../../guards/moderationGuard";
import { roleGuard } from "../../guards/roleGuard";
import { prisma } from "../../repositories/prismaClient";
import { TenantAuditRepository } from "../../repositories/tenantAudit.repository";
import { TenantFeatureRepository } from "../../repositories/tenantFeature.repository";
import { TenantGroupRepository } from "../../repositories/tenantGroup.repository";
import { TenantGroupSettingRepository } from "../../repositories/tenantGroupSetting.repository";
import type { CommandContext } from "../../types/command";
import type { Role } from "../../types/role";
import { extractMessageKeyAltJids, getIdentityCandidateJids, getMessageSenderJid, normalizeUserJid } from "../../utils/jid";
import { identityResolverService } from "../identity/identityResolver.service";
import { tenantFeatureService } from "../tenant/tenantFeature.service";
import { antiDeleteService } from "./antiDelete.service";
import { AntiSpamDetector } from "./antiSpamDetector.helper";

export interface AntiSpamConfigResult {
  tenantGroup: TenantGroup;
  featureSetting: TenantFeatureSetting;
  groupSetting: TenantGroupSetting;
}

export class AntiSpamService {
  private readonly detector = new AntiSpamDetector();

  constructor(
    private readonly tenantGroupRepository = new TenantGroupRepository(),
    private readonly tenantFeatureRepository = new TenantFeatureRepository(),
    private readonly tenantGroupSettingRepository = new TenantGroupSettingRepository(),
    private readonly guard: ModerationGuard = moderationGuard,
  ) {}

  async setAntiSpamEnabled(context: CommandContext, enabled: boolean): Promise<AntiSpamConfigResult> {
    const tenantGroup = await this.resolveManagedTenant(context);
    const result = await prisma.$transaction(async (tx) => {
      const featureRepo = new TenantFeatureRepository(tx);
      const settingRepo = new TenantGroupSettingRepository(tx);
      const auditRepo = new TenantAuditRepository(tx);
      await featureRepo.ensureForGroup(tenantGroup.groupJid);
      const featureSetting = await featureRepo.update(tenantGroup.groupJid, { antiSpamEnabled: enabled });
      const groupSetting = await settingRepo.ensureForGroup(tenantGroup.groupJid);
      await auditRepo.create({
        groupJid: tenantGroup.groupJid,
        actorJid: context.senderUserJid,
        action: TenantAuditAction.MODERATION_UPDATED,
        metadata: { tenantCode: tenantGroup.tenantCode, antiSpamEnabled: enabled },
      });
      return { tenantGroup, featureSetting, groupSetting };
    });
    tenantFeatureService.invalidateCache(tenantGroup.groupJid);
    return result;
  }

  async setAntiSpamMode(context: CommandContext, mode: AntiSpamMode): Promise<AntiSpamConfigResult> {
    const tenantGroup = await this.resolveManagedTenant(context);
    const result = await prisma.$transaction(async (tx) => {
      const featureRepo = new TenantFeatureRepository(tx);
      const settingRepo = new TenantGroupSettingRepository(tx);
      const auditRepo = new TenantAuditRepository(tx);
      const featureSetting = await featureRepo.ensureForGroup(tenantGroup.groupJid);
      await settingRepo.ensureForGroup(tenantGroup.groupJid);
      const groupSetting = await settingRepo.update(tenantGroup.groupJid, { antiSpamMode: mode });
      await auditRepo.create({
        groupJid: tenantGroup.groupJid,
        actorJid: context.senderUserJid,
        action: TenantAuditAction.MODERATION_UPDATED,
        metadata: { tenantCode: tenantGroup.tenantCode, antiSpamMode: mode },
      });
      return { tenantGroup, featureSetting, groupSetting };
    });
    tenantFeatureService.invalidateCache(tenantGroup.groupJid);
    return result;
  }

  async getAntiSpamConfig(context: CommandContext): Promise<AntiSpamConfigResult> {
    const tenantGroup = await this.resolveManagedTenant(context);
    const featureSetting = await this.tenantFeatureRepository.ensureForGroup(tenantGroup.groupJid);
    const groupSetting = await this.tenantGroupSettingRepository.ensureForGroup(tenantGroup.groupJid);
    return { tenantGroup, featureSetting, groupSetting };
  }

  async handleIncomingMessage(socket: WASocket, message: WAMessage): Promise<void> {
    const groupJid = message.key.remoteJid;
    if (!groupJid || message.key.fromMe || !groupJid.endsWith("@g.us")) return;

    const senderJid = getMessageSenderJid(groupJid, message.key.participant);
    const tenantGroup = await this.tenantGroupRepository.findByGroupJid(groupJid);
    if (!this.isTenantActive(tenantGroup)) return;

    const featureSetting = await this.tenantFeatureRepository.findByGroupJid(groupJid);
    if (!featureSetting?.antiSpamEnabled) return;

    let senderJids = getIdentityCandidateJids(senderJid, extractMessageKeyAltJids(message.key));
    if (typeof socket.groupMetadata === "function") {
      try {
        const resolved = identityResolverService.getCanonicalCandidateSet(await socket.groupMetadata(groupJid), senderJid);
        senderJids = Array.from(new Set([...senderJids, ...resolved]));
      } catch {
        // ignore
      }
    }
    const isPrivileged =
      senderJids.some((j) => roleGuard.isSuperOwner(j)) ||
      Boolean(tenantGroup.ownerJid && senderJids.includes(normalizeUserJid(tenantGroup.ownerJid)));
    if (isPrivileged) return;

    const reason = this.detector.detect(groupJid, senderJid, message);
    if (!reason || !this.detector.tryClaimActionCooldown(groupJid, senderJid)) return;

    const groupSetting = await this.tenantGroupSettingRepository.ensureForGroup(groupJid);
    if (groupSetting.antiSpamMode === AntiSpamMode.NORMAL) {
      await this.sendWarning(socket, groupJid, message, `Peringatan spam terdeteksi: ${reason}.`, [senderJid]);
      return;
    }

    const moderationContext = await this.resolveModerationContext(socket, groupJid, senderJids, tenantGroup);
    if (!moderationContext) {
      await this.sendWarning(socket, groupJid, message, "Pesan terdeteksi spam. Tindakan otomatis tidak dapat dijalankan.", [senderJid]);
      return;
    }

    if (groupSetting.antiSpamMode === AntiSpamMode.SOFT) {
      if (moderationContext.botIsAdmin) {
        await this.deleteMessageIfPossible(socket, message);
        await this.sendWarning(socket, groupJid, message, "Pesan terdeteksi spam dan sudah dihapus.", [senderJid]);
      } else {
        await this.sendWarning(socket, groupJid, message, "Pesan terdeteksi spam. Tindakan otomatis tidak dapat dijalankan.", [senderJid]);
      }
      return;
    }

    const autoKickResult = this.guard.canAutoKickUser(moderationContext);
    if (!autoKickResult.allowed) {
      if (moderationContext.botIsAdmin) await this.deleteMessageIfPossible(socket, message);
      await this.sendWarning(
        socket,
        groupJid,
        message,
        moderationContext.botIsAdmin
          ? "Pesan terdeteksi spam, tetapi user dilindungi dari kick."
          : "Pesan terdeteksi spam. Tindakan otomatis tidak dapat dijalankan.",
        [senderJid],
      );
      return;
    }

    await this.deleteMessageIfPossible(socket, message);
    await this.sendWarning(socket, groupJid, message, "Pesan terdeteksi spam. User akan dikeluarkan dari grup.", [senderJid]);
    await this.kickIfPossible(socket, groupJid, senderJid);
  }

  parseAntiSpamToggle(value: string): boolean {
    const normalized = value.trim().toLowerCase();
    if (normalized === "on") return true;
    if (normalized === "off") return false;
    throw new AppUserError("Status anti-spam harus *on* atau *off*. Contoh: *.antispam on*");
  }

  parseAntiSpamMode(value: string): AntiSpamMode {
    const normalized = value.trim().toLowerCase();
    if (normalized === "normal") return AntiSpamMode.NORMAL;
    if (normalized === "soft") return AntiSpamMode.SOFT;
    if (normalized === "strict") return AntiSpamMode.STRICT;
    throw new AppUserError("Mode anti-spam harus *normal*, *soft*, atau *strict*. Contoh: *.antispam mode soft*");
  }

  assertCanManageAntiSpam(role: Role): void {
    if (role === "SUPER_OWNER" || role === "TENANT_OWNER" || role === "TENANT_ADMIN") return;
    throw new AppUserError("Perintah anti-spam hanya dapat digunakan oleh Admin Grup atau Pemilik Grup.");
  }

  private async resolveManagedTenant(context: CommandContext): Promise<TenantGroup> {
    this.assertCanManageAntiSpam(context.role);
    return tenantFeatureService.resolveManagedTenant({
      actorJid: context.senderUserJid,
      actorRole: context.role,
      tenantGroup: context.tenantGroup,
      isGroup: context.isGroup,
    });
  }

  private isTenantActive(tenantGroup: TenantGroup | null): tenantGroup is TenantGroup {
    return Boolean(
      tenantGroup?.expiresAt &&
      tenantGroup.status === TenantStatus.ACTIVE &&
      !tenantGroup.isBlocked &&
      tenantGroup.expiresAt.getTime() > Date.now(),
    );
  }

  private async resolveModerationContext(
    socket: WASocket,
    groupJid: string,
    senderJids: string[],
    tenantGroup: TenantGroup,
  ): Promise<ModerationContextState | null> {
    try {
      return await this.guard.resolveContext({ socket, groupJid, senderJids, targetJids: senderJids, tenantGroup });
    } catch (error: unknown) {
      logger.warn({ error, groupJid }, "Gagal membaca metadata grup untuk antispam");
      return null;
    }
  }

  private async sendWarning(
    socket: WASocket,
    groupJid: string,
    message: WAMessage,
    text: string,
    mentions: string[] = [],
  ): Promise<void> {
    await socket.sendMessage(groupJid, { text, mentions }, { quoted: message });
  }

  private async deleteMessageIfPossible(socket: WASocket, message: WAMessage): Promise<void> {
    const remoteJid = message.key.remoteJid;
    const messageId = message.key.id;
    if (!remoteJid || !messageId) return;

    antiDeleteService.suppressModerationDelete(remoteJid, messageId);
    try {
      await socket.sendMessage(remoteJid, { delete: message.key });
    } catch (error: unknown) {
      logger.warn({ error, groupJid: remoteJid }, "Gagal menghapus pesan antispam");
    }
  }

  private async kickIfPossible(socket: WASocket, groupJid: string, senderJid: string): Promise<void> {
    try {
      await socket.groupParticipantsUpdate(groupJid, [senderJid], "remove");
    } catch (error: unknown) {
      logger.warn({ error, groupJid }, "Gagal kick pelanggar antispam");
    }
  }
}

export const antiSpamService = new AntiSpamService();
