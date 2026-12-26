import { logger } from "../../config/logger";
import { groupStatusService } from "../../services/media/groupStatus.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { uiUsage } from "../../utils/mobileUi";
import { formatUserSafeError } from "../../utils/userSafeError";
import {
  buildStatusPayload,
  canPostGroupStatus,
  resolveBotStatusRecipients,
} from "./groupStatus/groupStatusHelper";

async function handleGroupStatus(context: CommandContext): Promise<void> {
  if (!context.isGroup || !context.tenantGroup) {
    context.markFailed?.("rejected");
    await context.reply("Perintah *.sw* hanya dapat digunakan di dalam grup aktif.");
    return;
  }

  try {
    const allowed = await canPostGroupStatus(context);
    if (!allowed) {
      context.markFailed?.("rejected");
      await context.reply(
        "Perintah *.sw* (Status Grup) hanya dapat digunakan oleh Admin Grup atau Pemilik Grup.",
      );
      return;
    }

    const payload = await buildStatusPayload(context);
    if (!payload) {
      context.markFailed?.("rejected");
      await context.reply(
        uiUsage(
          "STATUS GRUP",
          ".sw <teks> atau balas foto/video/audio",
          [".sw Halo warga grup!"],
        ),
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
      "Status Grup berhasil diposting. Cek pada ikon lingkaran status grup di WhatsApp.",
    );
  } catch (error: unknown) {
    logger.error(
      { err: error, commandName: context.commandName, chatJid: context.chatJid },
      "Gagal mengirim Status Grup (.sw)",
    );
    context.markFailed?.("error");
    await context.reply(formatUserSafeError(error, "Gagal memposting Status Grup WhatsApp."));
  }
}

async function handleBotStatus(context: CommandContext): Promise<void> {
  if (context.role !== "SUPER_OWNER") {
    context.markFailed?.("rejected");
    await context.reply("Perintah *.upsw* hanya dapat digunakan oleh Pemilik Bot.");
    return;
  }

  try {
    const payload = await buildStatusPayload(context);
    if (!payload) {
      context.markFailed?.("rejected");
      await context.reply(
        uiUsage("STATUS BOT", ".upsw <teks> atau balas foto/video/audio", [".upsw MinjiBot aktif!"]),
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
      `Status akun bot berhasil diposting ke *${String(statusJidList.length)} penerima*.`,
    );
  } catch (error: unknown) {
    logger.error({ err: error, commandName: "upsw" }, "Gagal mengirim Status Bot (.upsw)");
    context.markFailed?.("error");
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
