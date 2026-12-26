import type { GroupMetadata } from "@whiskeysockets/baileys";

import { AppUserError } from "../../errors/appUserError";
import { moderationGuard, type ModerationGuard } from "../../guards/moderationGuard";
import { TenantGroupRepository } from "../../repositories/tenantGroup.repository";
import { TenantGroupSettingRepository } from "../../repositories/tenantGroupSetting.repository";
import { WarnRepository } from "../../repositories/warn.repository";
import type { CommandContext } from "../../types/command";
import { extractContactCandidateJids, getIdentityCandidateJids, normalizeUserJid } from "../../utils/jid";
import { extractTargetJidFromMessage } from "../../utils/moderationTarget";
import { uiBoldField, uiField, uiHeader } from "../../utils/mobileUi";
import {
  formatWarnIssuedMessage,
  formatWarnThresholdMessage,
  formatWarnsHistoryResult,
} from "./warnFormatter.helper";

export interface WarnResult {
  message: string;
  mentions: string[];
}

export class WarnService {
  private readonly inFlightWarnKeys = new Set<string>();

  constructor(
    private readonly warnRepo: WarnRepository = new WarnRepository(),
    private readonly groupSettingRepo: TenantGroupSettingRepository = new TenantGroupSettingRepository(),
    private readonly tenantGroupRepo: TenantGroupRepository = new TenantGroupRepository(),
    private readonly guard: ModerationGuard = moderationGuard,
  ) {}

  async warn(context: CommandContext): Promise<WarnResult> {
    this.assertGroup(context);

    const { targetJid, reason } = await this.resolveTargetAndReason(context);
    const tenantGroup = (await this.tenantGroupRepo.findByGroupJid(context.chatJid)) ?? undefined;
    const moderationContext = await this.guard.resolveContext({
      socket: context.socket,
      groupJid: context.chatJid,
      senderJids: getIdentityCandidateJids(context.senderUserJid),
      targetJids: getIdentityCandidateJids(targetJid),
      tenantGroup,
    });

    this.assertCanModerate(moderationContext.sender);

    if (moderationContext.target.userJid === moderationContext.sender.userJid) {
      throw new AppUserError("Kamu tidak dapat memberikan peringatan kepada diri sendiri.");
    }
    if (this.guard.isProtectedUser(moderationContext.target)) {
      throw new AppUserError("Tidak dapat memberikan peringatan kepada bot atau pemilik grup.");
    }

    const lockKey = `${context.chatJid}:${targetJid}`;
    if (this.inFlightWarnKeys.has(lockKey)) {
      throw new AppUserError("Peringatan untuk anggota ini sedang diproses. Tunggu sebentar.");
    }
    this.inFlightWarnKeys.add(lockKey);

    try {
      await this.warnRepo.create({ groupJid: context.chatJid, userJid: targetJid, issuerJid: context.senderUserJid, reason });
      const activeCount = await this.warnRepo.countActiveWarnings(context.chatJid, targetJid);
      const settings = await this.groupSettingRepo.ensureForGroup(context.chatJid);
      const threshold = settings.warnThreshold;
      const targetMention = `@${targetJid.split("@")[0] ?? ""}`;

      if (activeCount >= threshold && settings.warnAction === "KICK") {
        if (!moderationContext.botIsAdmin) {
          return {
            message: formatWarnThresholdMessage({ outcome: "bot_not_admin", targetMention, activeCount, threshold, reason }),
            mentions: [targetJid],
          };
        }
        try {
          await context.socket.groupParticipantsUpdate(context.chatJid, [targetJid], "remove");
          await this.warnRepo.resetWarnings(context.chatJid, targetJid);
          return {
            message: formatWarnThresholdMessage({ outcome: "kicked", targetMention, activeCount, threshold, reason }),
            mentions: [targetJid],
          };
        } catch {
          return {
            message: formatWarnThresholdMessage({ outcome: "kick_failed", targetMention, activeCount, threshold, reason }),
            mentions: [targetJid],
          };
        }
      }

      return {
        message: formatWarnIssuedMessage({ targetMention, reason, activeCount, threshold }),
        mentions: [targetJid],
      };
    } finally {
      this.inFlightWarnKeys.delete(lockKey);
    }
  }

  async unwarn(context: CommandContext): Promise<WarnResult> {
    this.assertGroup(context);
    const targetJid = await this.resolveTargetJid(context);
    const tenantGroup = (await this.tenantGroupRepo.findByGroupJid(context.chatJid)) ?? undefined;
    const moderationContext = await this.guard.resolveContext({
      socket: context.socket,
      groupJid: context.chatJid,
      senderJids: getIdentityCandidateJids(context.senderUserJid),
      targetJids: getIdentityCandidateJids(targetJid),
      tenantGroup,
    });
    this.assertCanModerate(moderationContext.sender);

    const removed = await this.warnRepo.removeLatestWarning(context.chatJid, targetJid);
    const targetMention = `@${targetJid.split("@")[0] ?? ""}`;
    if (!removed) {
      return { message: `${targetMention} tidak memiliki riwayat peringatan.`, mentions: [targetJid] };
    }

    const activeCount = await this.warnRepo.countActiveWarnings(context.chatJid, targetJid);
    const settings = await this.groupSettingRepo.ensureForGroup(context.chatJid);
    return {
      message: [
        uiHeader("PERINGATAN DIBATALKAN"),
        `1 poin peringatan untuk ${targetMention} berhasil dihapus.`,
        uiField("Peringatan Dihapus", `"${removed.reason}"`),
        uiBoldField("Status Saat Ini", `${String(activeCount)} / ${String(settings.warnThreshold)} peringatan`),
      ].join("\n"),
      mentions: [targetJid],
    };
  }

  async getWarns(context: CommandContext): Promise<WarnResult> {
    this.assertGroup(context);
    const targetJid = extractTargetJidFromMessage(context, { allowPhoneArgument: true }) ?? context.senderUserJid;
    const warnings = await this.warnRepo.findWarnings(context.chatJid, targetJid);
    const settings = await this.groupSettingRepo.ensureForGroup(context.chatJid);
    const targetMention = `@${targetJid.split("@")[0] ?? ""}`;

    if (warnings.length === 0) {
      return {
        message: `${targetMention} tidak memiliki riwayat peringatan. Status aman.`,
        mentions: [targetJid],
      };
    }
    return formatWarnsHistoryResult({ targetJid, targetMention, warnings, threshold: settings.warnThreshold });
  }

  async resetWarn(context: CommandContext): Promise<WarnResult> {
    this.assertGroup(context);
    const targetJid = await this.resolveTargetJid(context);
    const tenantGroup = (await this.tenantGroupRepo.findByGroupJid(context.chatJid)) ?? undefined;
    const moderationContext = await this.guard.resolveContext({
      socket: context.socket,
      groupJid: context.chatJid,
      senderJids: getIdentityCandidateJids(context.senderUserJid),
      targetJids: getIdentityCandidateJids(targetJid),
      tenantGroup,
    });
    this.assertCanModerate(moderationContext.sender);

    const deletedCount = await this.warnRepo.resetWarnings(context.chatJid, targetJid);
    const targetMention = `@${targetJid.split("@")[0] ?? ""}`;
    if (deletedCount === 0) {
      return { message: `${targetMention} tidak memiliki peringatan untuk direset.`, mentions: [targetJid] };
    }
    return {
      message: [
        uiHeader("RESET PERINGATAN"),
        `Seluruh poin peringatan (*${String(deletedCount)} poin*) untuk ${targetMention} berhasil direset menjadi 0.`,
      ].join("\n"),
      mentions: [targetJid],
    };
  }

  async setWarnThreshold(context: CommandContext): Promise<string> {
    this.assertGroup(context);
    const rawNum = context.args[0];
    const threshold = Number(rawNum);
    if (!rawNum || Number.isNaN(threshold) || threshold < 1 || threshold > 10) {
      throw new AppUserError("Batas peringatan harus berupa angka 1 sampai 10. Contoh: *.setwarn 3*");
    }

    const tenantGroup = (await this.tenantGroupRepo.findByGroupJid(context.chatJid)) ?? undefined;
    const moderationContext = await this.guard.resolveContext({
      socket: context.socket,
      groupJid: context.chatJid,
      senderJids: getIdentityCandidateJids(context.senderUserJid),
      targetJids: getIdentityCandidateJids(context.senderUserJid),
      tenantGroup,
    });
    if (!moderationContext.sender.isSuperOwner && !moderationContext.sender.isTenantOwner && !moderationContext.sender.isTenantAdmin) {
      throw new AppUserError("Hanya Pemilik Grup atau Admin Grup yang dapat mengubah batas peringatan.");
    }

    await this.groupSettingRepo.ensureForGroup(context.chatJid);
    await this.groupSettingRepo.update(context.chatJid, { warnThreshold: threshold });
    return `Batas peringatan grup berhasil diubah menjadi *${String(threshold)}* kali.`;
  }

  private assertGroup(context: CommandContext): void {
    if (!context.isGroup) throw new AppUserError("Perintah ini hanya dapat digunakan di dalam grup.");
  }

  private assertCanModerate(sender: {
    isSuperOwner: boolean;
    isTenantOwner: boolean;
    isTenantAdmin: boolean;
    isGroupAdmin: boolean;
  }): void {
    if (!sender.isSuperOwner && !sender.isTenantOwner && !sender.isTenantAdmin && !sender.isGroupAdmin) {
      throw new AppUserError("Kamu tidak memiliki izin untuk menggunakan perintah moderasi ini.");
    }
  }

  private async resolveTargetJid(context: CommandContext): Promise<string> {
    const targetJid = extractTargetJidFromMessage(context, { allowPhoneArgument: true });
    if (!targetJid) throw new AppUserError("Tag (@anggota) atau balas pesan anggota yang dituju.");
    this.assertUserInGroup(await context.socket.groupMetadata(context.chatJid), targetJid);
    return targetJid;
  }

  private async resolveTargetAndReason(context: CommandContext): Promise<{ targetJid: string; reason: string }> {
    const targetFromMentionOrPhone = extractTargetJidFromMessage(context, { allowPhoneArgument: true });
    let targetJid: string | null = null;
    let reason = "Melanggar peraturan grup";

    if (
      Boolean(context.quoted?.participantJid) &&
      context.quoted?.participantJid &&
      !context.mentionedJids.length &&
      !context.args[0]?.match(/^\+?\d{8,15}$/)
    ) {
      targetJid = normalizeUserJid(context.quoted.participantJid);
      const text = context.args.join(" ").trim();
      if (text.length > 0) reason = text;
    } else {
      targetJid = targetFromMentionOrPhone;
      const text = context.args.slice(1).join(" ").trim();
      if (text.length > 0) reason = text;
    }

    if (!targetJid) {
      throw new AppUserError("Tag (@anggota) atau balas pesan yang ingin diberi peringatan.\nContoh: *.warn @anggota spam stiker*");
    }
    this.assertUserInGroup(await context.socket.groupMetadata(context.chatJid), targetJid);
    return { targetJid, reason };
  }

  private assertUserInGroup(metadata: GroupMetadata, targetJid: string): void {
    const candidateJids = getIdentityCandidateJids(targetJid);
    const exists = metadata.participants.some((participant) =>
      extractContactCandidateJids(participant).some((candidate) => candidateJids.includes(candidate)),
    );
    if (!exists) throw new AppUserError("Anggota tersebut tidak ditemukan di grup ini.");
  }
}

export const warnService = new WarnService();
