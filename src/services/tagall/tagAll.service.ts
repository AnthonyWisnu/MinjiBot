import type { GroupMetadata } from "@whiskeysockets/baileys";

import { logger } from "../../config/logger";
import { AppUserError } from "../../errors/appUserError";
import { TenantGroupSettingRepository } from "../../repositories/tenantGroupSetting.repository";
import type { CommandContext } from "../../types/command";
import type { Role } from "../../types/role";
import { uiHeader } from "../../utils/mobileUi";

const TAG_ALL_ALLOWED_ROLES: readonly Role[] = ["SUPER_OWNER", "TENANT_OWNER", "TENANT_ADMIN"];

export interface TagAllResult {
  mentionedCount: number;
}

export class TagAllService {
  private readonly cooldownUntilByGroup = new Map<string, number>();

  constructor(private readonly tenantGroupSettingRepository = new TenantGroupSettingRepository()) {}

  async sendTagAll(context: CommandContext, message: string): Promise<TagAllResult> {
    if (!context.isGroup) {
      throw new AppUserError("Perintah ini hanya bisa digunakan di dalam grup.");
    }

    if (!TAG_ALL_ALLOWED_ROLES.includes(context.role)) {
      throw new AppUserError("Perintah ini hanya bisa digunakan oleh Admin Grup atau Pemilik Grup.");
    }

    const cleanMessage = message.trim();
    if (cleanMessage.length === 0) {
      throw new AppUserError("Tulis pesan pengumuman terlebih dahulu.\nContoh: *.tagall Rapat mulai jam 8 malam*");
    }

    const setting = await this.tenantGroupSettingRepository.ensureForGroup(context.chatJid);
    this.assertCooldownAvailable(context.chatJid, setting.tagAllCooldownSec);

    const metadata = await this.getGroupMetadata(context);
    const mentions = metadata.participants
      .map((participant) => participant.id)
      .filter((participantJid) => participantJid.length > 0);

    if (mentions.length === 0) {
      throw new AppUserError("Tidak ada anggota yang bisa disebut di grup ini.");
    }

    await context.socket.sendMessage(
      context.chatJid,
      {
        text: cleanMessage,
        mentions,
      },
      {
        quoted: context.message,
      },
    );

    this.setCooldown(context.chatJid, setting.tagAllCooldownSec);

    return {
      mentionedCount: mentions.length,
    };
  }

  async sendHideTag(context: CommandContext, message: string): Promise<TagAllResult> {
    if (!context.isGroup) {
      throw new AppUserError("Perintah ini hanya bisa digunakan di dalam grup.");
    }

    if (!TAG_ALL_ALLOWED_ROLES.includes(context.role)) {
      throw new AppUserError("Perintah ini hanya bisa digunakan oleh Admin Grup atau Pemilik Grup.");
    }

    const cleanMessage = message.trim();
    if (cleanMessage.length === 0) {
      throw new AppUserError("Tulis pesan pengumuman terlebih dahulu.\nContoh: *.hidetag Info penting untuk semua*");
    }

    const setting = await this.tenantGroupSettingRepository.ensureForGroup(context.chatJid);
    this.assertCooldownAvailable(context.chatJid, setting.tagAllCooldownSec);

    const metadata = await this.getGroupMetadata(context);
    const mentions = metadata.participants
      .map((participant) => participant.id)
      .filter((participantJid) => participantJid.length > 0);

    if (mentions.length === 0) {
      throw new AppUserError("Tidak ada anggota yang bisa disebut di grup ini.");
    }

    await context.socket.sendMessage(
      context.chatJid,
      {
        text: `${uiHeader("PENGUMUMAN")}\n${cleanMessage}`,
        mentions,
      },
      {
        quoted: context.message,
      },
    );

    this.setCooldown(context.chatJid, setting.tagAllCooldownSec);

    return {
      mentionedCount: mentions.length,
    };
  }

  private assertCooldownAvailable(groupJid: string, cooldownSec: number): void {
    if (cooldownSec <= 0) {
      return;
    }

    const now = Date.now();
    const cooldownUntil = this.cooldownUntilByGroup.get(groupJid) ?? 0;

    if (cooldownUntil <= now) {
      return;
    }

    const remainingSec = Math.ceil((cooldownUntil - now) / 1000);
    throw new AppUserError(`Fitur pengumuman semua anggota masih dalam jeda. Coba lagi dalam ${String(remainingSec)} detik.`);
  }

  private setCooldown(groupJid: string, cooldownSec: number): void {
    if (cooldownSec <= 0) {
      this.cooldownUntilByGroup.delete(groupJid);
      return;
    }

    const now = Date.now();
    this.cooldownUntilByGroup.set(groupJid, now + cooldownSec * 1000);

    if (this.cooldownUntilByGroup.size > 100) {
      for (const [jid, expiry] of this.cooldownUntilByGroup.entries()) {
        if (now >= expiry) {
          this.cooldownUntilByGroup.delete(jid);
        }
      }
    }
  }

  private async getGroupMetadata(context: CommandContext): Promise<GroupMetadata> {
    try {
      return await context.socket.groupMetadata(context.chatJid);
    } catch (error: unknown) {
      logger.error(
        {
          error,
          groupJid: context.chatJid,
        },
        "Gagal mengambil metadata grup untuk tag all",
      );

      throw new AppUserError("Gagal membaca daftar anggota grup saat ini. Coba lagi sebentar.");
    }
  }
}

export const tagAllService = new TagAllService();
