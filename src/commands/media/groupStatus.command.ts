import { logger } from "../../config/logger";
import { groupStatusService } from "../../services/media/groupStatus.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { formatUserSafeError } from "../../utils/userSafeError";
import {
  buildStatusPayload,
  canPostGroupStatus,
  resolveBotStatusRecipients,
} from "./groupStatus/groupStatusHelper";

async function handleGroupStatus(context: CommandContext): Promise<void> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah .sw hanya dapat digunakan di dalam grup aktif.");
    return;
  }

  try {
    const allowed = await canPostGroupStatus(context);
    if (!allowed) {
      await context.reply(
        "Perintah .sw (Status Grup) hanya dapat digunakan oleh Admin Grup, Tenant Admin, atau Owner.",
      );
      return;
    }

    const payload = await buildStatusPayload(context);
    if (!payload) {
      await context.reply(
        "Kirim/reply foto, video, audio, atau ketik teks setelah .sw.\nContoh: .sw Halo warga grup!",
      );
      return;
    }

    await groupStatusService.postGroupStatus({
      socket: context.socket,
      groupJid: context.chatJid,
      senderUserJid: context.senderUserJid,
      content: payload,
      bypassCooldown: context.role === "SUPER_OWNER",
    });

    await context.reply(
      "Status Grup WhatsApp sudah dikirim ke server. Cek pada ikon/ring status grup (membutuhkan WhatsApp versi terbaru).",
    );
  } catch (error: unknown) {
    logger.error(
      { err: error, commandName: context.commandName, chatJid: context.chatJid },
      "Gagal mengirim Status Grup (.sw)",
    );
    await context.reply(formatUserSafeError(error, "Gagal memposting Status Grup WhatsApp."));
  }
}

async function handleBotStatus(context: CommandContext): Promise<void> {
  if (context.role !== "SUPER_OWNER") {
    await context.reply("Perintah .upsw hanya dapat digunakan oleh Super Owner.");
    return;
  }

  try {
    const payload = await buildStatusPayload(context);
    if (!payload) {
      await context.reply(
        "Kirim/reply foto, video, audio, atau ketik teks setelah .upsw.\nContoh: .upsw MinjiBot online!",
      );
      return;
    }

    const statusJidList = await resolveBotStatusRecipients(context);

    await groupStatusService.postBotStatus({
      socket: context.socket,
      statusJidList,
      content: payload,
    });

    await context.reply(
      `Status akun bot berhasil diposting ke ${String(statusJidList.length)} penerima!`,
    );
  } catch (error: unknown) {
    logger.error({ err: error, commandName: "upsw" }, "Gagal mengirim Status Bot (.upsw)");
    await context.reply(formatUserSafeError(error, "Gagal memposting Status Bot."));
  }
}

export const groupStatusCommands: CommandDefinition[] = [
  {
    name: "sw",
    aliases: ["swgc", "tagsw"],
    execute: handleGroupStatus,
  },
  {
    name: "upsw",
    execute: handleBotStatus,
  },
];
