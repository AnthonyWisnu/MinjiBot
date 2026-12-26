import {
  TenantAuditAction,
  TenantStatus,
  type TenantFeatureSetting,
  type TenantGroup,
} from "@prisma/client";
import type { proto, WAMessage, WASocket } from "@whiskeysockets/baileys";

import { AppUserError } from "../../errors/appUserError";
import { roleGuard } from "../../guards/roleGuard";
import { prisma } from "../../repositories/prismaClient";
import { TenantAuditRepository } from "../../repositories/tenantAudit.repository";
import { TenantFeatureRepository } from "../../repositories/tenantFeature.repository";
import { TenantGroupRepository } from "../../repositories/tenantGroup.repository";
import type { CommandContext } from "../../types/command";
import {
  extractContactCandidateJids,
  extractMessageKeyAltJids,
  getIdentityCandidateJids,
  getUniqueNormalizedJids,
  isPhoneUserJid,
  normalizeJid,
  normalizeUserJid,
} from "../../utils/jid";
import { uiField, uiHeader } from "../../utils/mobileUi";
import { tenantFeatureService } from "../tenant/tenantFeature.service";
import { AntiDeleteMessageStore, MAX_TOTAL_MEDIA_BYTES } from "./antiDeleteCache.helper";

export { MAX_TOTAL_MEDIA_BYTES };

export interface AntiDeleteConfigResult {
  tenantGroup: TenantGroup;
  featureSetting: TenantFeatureSetting;
}

export class AntiDeleteService {
  private readonly store = new AntiDeleteMessageStore();

  constructor(
    private readonly tenantGroupRepository = new TenantGroupRepository(),
    private readonly tenantFeatureRepository = new TenantFeatureRepository(),
  ) {}

  getCurrentMediaBytes(): number {
    return this.store.getCurrentMediaBytes();
  }

  suppressModerationDelete(chatJid: string, messageId: string): void {
    this.store.suppressModerationDelete(chatJid, messageId);
  }

  async setAntiDeleteEnabled(
    context: CommandContext,
    enabled: boolean,
  ): Promise<AntiDeleteConfigResult> {
    const tenantGroup = await this.resolveManagedTenant(context);

    const result = await prisma.$transaction(async (tx) => {
      const tenantFeatureRepository = new TenantFeatureRepository(tx);
      const tenantAuditRepository = new TenantAuditRepository(tx);

      await tenantFeatureRepository.ensureForGroup(tenantGroup.groupJid);
      const featureSetting = await tenantFeatureRepository.update(tenantGroup.groupJid, {
        antiDeleteEnabled: enabled,
      });

      await tenantAuditRepository.create({
        groupJid: tenantGroup.groupJid,
        actorJid: context.senderUserJid,
        action: TenantAuditAction.MODERATION_UPDATED,
        metadata: { tenantCode: tenantGroup.tenantCode, antiDeleteEnabled: enabled },
      });

      return { tenantGroup, featureSetting };
    });

    tenantFeatureService.invalidateCache(tenantGroup.groupJid);
    return result;
  }

  async cacheMessage(msg: WAMessage): Promise<void> {
    await Promise.resolve();
    this.store.cacheMessage(msg);
  }

  async handleMessageRevoke(
    socket: WASocket,
    key: proto.IMessageKey,
    revokerJid?: string | null,
  ): Promise<void> {
    const remoteJid = key.remoteJid;
    const id = key.id;
    if (!remoteJid || !remoteJid.endsWith("@g.us") || !id || key.fromMe) return;

    const groupJid = normalizeJid(remoteJid);
    const cacheKey = `${groupJid}:${id}`;

    if (this.store.isSuppressed(cacheKey)) {
      this.store.deleteFromCache(cacheKey);
      return;
    }

    const cached = this.store.consumeCached(cacheKey);
    if (!cached) return;

    if (revokerJid) {
      const normalizedRevoker = normalizeUserJid(revokerJid);
      const senderCandidates = getUniqueNormalizedJids([cached.senderJid, ...(cached.senderAltJids ?? [])]);
      if (!senderCandidates.includes(normalizedRevoker)) return;
    }

    const tenantGroup = await this.tenantGroupRepository.findByGroupJid(groupJid);
    if (!this.isTenantActive(tenantGroup)) return;

    const featureSetting = await this.tenantFeatureRepository.findByGroupJid(groupJid);
    if (!featureSetting?.antiDeleteEnabled) return;

    const allSenderCandidates = await this.collectSenderCandidates(socket, groupJid, key, cached);
    if (this.isProtectedSender(cached.senderJid, allSenderCandidates, tenantGroup, socket.user?.id)) {
      return;
    }

    const preferredPhoneJid = allSenderCandidates.find((j) => isPhoneUserJid(j)) ?? cached.senderJid;
    const senderPhone = preferredPhoneJid.split("@")[0] ?? preferredPhoneJid;
    const mentions = getUniqueNormalizedJids([cached.senderJid, ...(cached.senderAltJids ?? []), ...allSenderCandidates]);
    const timeStr = new Date(cached.timestamp).toLocaleTimeString("id-ID", {
      timeZone: "Asia/Jakarta",
      hour: "2-digit",
      minute: "2-digit",
    });

    const header = [
      uiHeader("DETEKSI PESAN DITARIK"),
      uiField("Pengirim", `@${senderPhone}`),
      uiField("Waktu", `${timeStr} WIB`),
    ].join("\n");

    if (cached.mediaBuffer && cached.mediaType === "image") {
      await socket.sendMessage(groupJid, {
        image: cached.mediaBuffer,
        caption: `${header}\n\nPesan: ${cached.caption ?? "(Foto)"}`,
        mentions,
      });
      return;
    }

    if (cached.mediaBuffer && cached.mediaType === "sticker") {
      await socket.sendMessage(groupJid, { text: `${header}\n\nPesan: (Stiker di bawah)`, mentions });
      await socket.sendMessage(groupJid, { sticker: cached.mediaBuffer });
      return;
    }

    const messageContent = cached.text ?? cached.caption ?? "(Pesan tanpa teks)";
    await socket.sendMessage(groupJid, { text: `${header}\n\nIsi Pesan:\n${messageContent}`, mentions });
  }

  parseAntiDeleteToggle(value: string): boolean {
    const normalized = value.trim().toLowerCase();
    if (normalized === "on") return true;
    if (normalized === "off") return false;
    throw new AppUserError("Status anti-delete harus *on* atau *off*. Contoh: *.antidelete on*");
  }

  isProtectedSender(
    senderJid: string,
    senderAltJidsOrTenantGroup?: string[] | TenantGroup | null,
    tenantGroupOrBotJid?: TenantGroup | string | null,
    maybeBotJid?: string | null,
  ): boolean {
    const senderAltJids = Array.isArray(senderAltJidsOrTenantGroup) ? senderAltJidsOrTenantGroup : [];
    const tenantGroup = Array.isArray(senderAltJidsOrTenantGroup)
      ? ((tenantGroupOrBotJid as TenantGroup | null | undefined) ?? null)
      : (senderAltJidsOrTenantGroup ?? null);
    const botJid = Array.isArray(senderAltJidsOrTenantGroup)
      ? (maybeBotJid ?? null)
      : ((tenantGroupOrBotJid as string | null | undefined) ?? null);

    for (const jid of getIdentityCandidateJids(senderJid, senderAltJids)) {
      if (roleGuard.isSuperOwner(jid)) return true;
      if (tenantGroup?.ownerJid && normalizeUserJid(tenantGroup.ownerJid) === jid) return true;
      if (botJid && normalizeUserJid(botJid) === jid) return true;
    }
    return false;
  }

  private async collectSenderCandidates(
    socket: WASocket,
    groupJid: string,
    key: proto.IMessageKey,
    cached: { senderJid: string; senderAltJids?: string[] },
  ): Promise<string[]> {
    const candidates = getUniqueNormalizedJids([
      cached.senderJid,
      ...(cached.senderAltJids ?? []),
      ...extractMessageKeyAltJids(key),
    ]);

    if (candidates.some((j) => j.endsWith("@lid")) && typeof socket.groupMetadata === "function") {
      try {
        const metadata = await socket.groupMetadata(groupJid);
        const matched = metadata.participants.find((p) =>
          extractContactCandidateJids(p).some((c) => candidates.includes(c)),
        );
        if (matched) candidates.push(...extractContactCandidateJids(matched));
      } catch {
        // ignore
      }
    }
    return candidates;
  }

  private async resolveManagedTenant(context: CommandContext): Promise<TenantGroup> {
    if (context.role !== "SUPER_OWNER" && context.role !== "TENANT_OWNER" && context.role !== "TENANT_ADMIN") {
      throw new AppUserError("Perintah ini hanya dapat digunakan oleh Admin Grup atau Pemilik Grup.");
    }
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
}

export const antiDeleteService = new AntiDeleteService();
