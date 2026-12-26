import {
  TenantAuditAction,
  TenantStatus,
  type TenantFeatureSetting,
  type TenantGroup,
  type TenantGroupSetting,
} from "@prisma/client";
import type { WASocket } from "@whiskeysockets/baileys";

import { AppUserError } from "../../errors/appUserError";
import { prisma } from "../../repositories/prismaClient";
import { TenantAuditRepository } from "../../repositories/tenantAudit.repository";
import { TenantFeatureRepository } from "../../repositories/tenantFeature.repository";
import { TenantGroupRepository } from "../../repositories/tenantGroup.repository";
import { TenantGroupSettingRepository } from "../../repositories/tenantGroupSetting.repository";
import type { CommandContext } from "../../types/command";
import type { Role } from "../../types/role";
import { normalizeJid } from "../../utils/jid";
import { tenantFeatureService } from "../tenant/tenantFeature.service";
import {
  DEFAULT_GOODBYE_MESSAGE,
  DEFAULT_WELCOME_MESSAGE,
  type GroupParticipantsUpdate,
  dispatchGoodbyeMessages,
  dispatchWelcomeMessages,
  renderTemplateMessage,
} from "./welcomeDispatcher.helper";

export { DEFAULT_GOODBYE_MESSAGE, DEFAULT_WELCOME_MESSAGE, type GroupParticipantsUpdate };

export interface WelcomeConfigResult {
  tenantGroup: TenantGroup;
  featureSetting: TenantFeatureSetting;
  groupSetting: TenantGroupSetting;
}

export type GoodbyeConfigResult = WelcomeConfigResult;

export class WelcomeService {
  constructor(
    private readonly tenantGroupRepository = new TenantGroupRepository(),
    private readonly tenantFeatureRepository = new TenantFeatureRepository(),
    private readonly tenantGroupSettingRepository = new TenantGroupSettingRepository(),
  ) {}

  async setWelcomeEnabled(context: CommandContext, enabled: boolean): Promise<WelcomeConfigResult> {
    return this.updateFeatureFlag(context, { welcomeEnabled: enabled }, { welcomeEnabled: enabled });
  }

  async setWelcomeMessage(context: CommandContext, welcomeMessage: string): Promise<WelcomeConfigResult> {
    return this.updateGroupSetting(context, { welcomeMessage }, { welcomeMessageUpdated: true });
  }

  async setGoodbyeEnabled(context: CommandContext, enabled: boolean): Promise<GoodbyeConfigResult> {
    return this.updateFeatureFlag(context, { goodbyeEnabled: enabled }, { goodbyeEnabled: enabled });
  }

  async setGoodbyeMessage(context: CommandContext, goodbyeMessage: string): Promise<GoodbyeConfigResult> {
    return this.updateGroupSetting(context, { goodbyeMessage }, { goodbyeMessageUpdated: true });
  }

  async handleParticipantsUpdate(socket: WASocket, update: GroupParticipantsUpdate): Promise<void> {
    if (update.participants.length === 0) return;

    const groupJid = normalizeJid(update.id);
    const tenantGroup = await this.tenantGroupRepository.findByGroupJid(groupJid);
    if (!this.isTenantActive(tenantGroup)) return;

    const featureSetting = await this.tenantFeatureRepository.findByGroupJid(groupJid);
    if (update.action === "add") {
      if (!featureSetting?.welcomeEnabled) return;
      const groupSetting = await this.tenantGroupSettingRepository.ensureForGroup(groupJid);
      await dispatchWelcomeMessages({ socket, update, tenantGroup, welcomeTemplate: groupSetting.welcomeMessage });
    } else if (update.action === "remove") {
      if (!featureSetting?.goodbyeEnabled) return;
      const groupSetting = await this.tenantGroupSettingRepository.ensureForGroup(groupJid);
      await dispatchGoodbyeMessages({ socket, update, tenantGroup, goodbyeTemplate: groupSetting.goodbyeMessage });
    }
  }

  parseWelcomeToggle(value: string): boolean {
    return this.parseToggle(value, "welcome");
  }

  parseGoodbyeToggle(value: string): boolean {
    return this.parseToggle(value, "goodbye");
  }

  assertCanManageWelcome(role: Role): void {
    this.assertCanManage(role, "welcome");
  }

  assertCanManageGoodbye(role: Role): void {
    this.assertCanManage(role, "goodbye");
  }

  renderMessage(template: string, tenantGroup: TenantGroup, mentions: string[]): string {
    return renderTemplateMessage(template, tenantGroup, mentions);
  }

  renderWelcomeMessage(template: string, tenantGroup: TenantGroup, mentions: string[]): string {
    return renderTemplateMessage(template, tenantGroup, mentions);
  }

  private async updateFeatureFlag(
    context: CommandContext,
    data: { welcomeEnabled?: boolean; goodbyeEnabled?: boolean },
    auditMeta: Record<string, boolean>,
  ): Promise<WelcomeConfigResult> {
    const tenantGroup = await this.resolveManagedTenant(context);
    const result = await prisma.$transaction(async (tx) => {
      const featureRepo = new TenantFeatureRepository(tx);
      const settingRepo = new TenantGroupSettingRepository(tx);
      const auditRepo = new TenantAuditRepository(tx);
      await featureRepo.ensureForGroup(tenantGroup.groupJid);
      const featureSetting = await featureRepo.update(tenantGroup.groupJid, data);
      const groupSetting = await settingRepo.ensureForGroup(tenantGroup.groupJid);
      await auditRepo.create({
        groupJid: tenantGroup.groupJid,
        actorJid: context.senderUserJid,
        action: TenantAuditAction.WELCOME_UPDATED,
        metadata: { tenantCode: tenantGroup.tenantCode, ...auditMeta },
      });
      return { tenantGroup, featureSetting, groupSetting };
    });
    tenantFeatureService.invalidateCache(tenantGroup.groupJid);
    return result;
  }

  private async updateGroupSetting(
    context: CommandContext,
    data: { welcomeMessage?: string; goodbyeMessage?: string },
    auditMeta: Record<string, boolean>,
  ): Promise<WelcomeConfigResult> {
    const tenantGroup = await this.resolveManagedTenant(context);
    return prisma.$transaction(async (tx) => {
      const featureRepo = new TenantFeatureRepository(tx);
      const settingRepo = new TenantGroupSettingRepository(tx);
      const auditRepo = new TenantAuditRepository(tx);
      const featureSetting = await featureRepo.ensureForGroup(tenantGroup.groupJid);
      await settingRepo.ensureForGroup(tenantGroup.groupJid);
      const groupSetting = await settingRepo.update(tenantGroup.groupJid, data);
      await auditRepo.create({
        groupJid: tenantGroup.groupJid,
        actorJid: context.senderUserJid,
        action: TenantAuditAction.WELCOME_UPDATED,
        metadata: { tenantCode: tenantGroup.tenantCode, ...auditMeta },
      });
      return { tenantGroup, featureSetting, groupSetting };
    });
  }

  private parseToggle(value: string, label: string): boolean {
    const normalized = value.trim().toLowerCase();
    if (normalized === "on") return true;
    if (normalized === "off") return false;
    throw new AppUserError(`Status ${label} harus *on* atau *off*. Contoh: *.${label} on*`);
  }

  private assertCanManage(role: Role, label: string): void {
    if (role === "SUPER_OWNER" || role === "TENANT_OWNER" || role === "TENANT_ADMIN") return;
    throw new AppUserError(`Pengaturan ${label} hanya dapat digunakan oleh Admin Grup atau Pemilik Grup.`);
  }

  private async resolveManagedTenant(context: CommandContext): Promise<TenantGroup> {
    this.assertCanManageWelcome(context.role);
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

export const welcomeService = new WelcomeService();
