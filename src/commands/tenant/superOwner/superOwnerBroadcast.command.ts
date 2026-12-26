import { logger } from "../../../config/logger";
import { AppUserError } from "../../../errors/appUserError";
import {
  superOwnerBroadcastService,
  type BroadcastMediaPayload,
} from "../../../services/tenant/superOwnerBroadcast.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { downloadBoundedMediaBuffer } from "../../../utils/boundedMediaDownload";
import { resolveMediaTarget } from "../../../utils/mediaTarget";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureSuperOwner } from "./superOwnerTenantContext";

const MAX_BROADCAST_MEDIA_BYTES = 25 * 1024 * 1024;

async function extractBroadcastMedia(
  context: CommandContext,
): Promise<BroadcastMediaPayload | null> {
  const target = resolveMediaTarget(context, ["image", "video"]);
  if (!target) return null;

  if (target.fileLength && target.fileLength > MAX_BROADCAST_MEDIA_BYTES) {
    throw new AppUserError("Ukuran media broadcast maksimal 25 MB.");
  }

  const buffer = await downloadBoundedMediaBuffer(target.message, MAX_BROADCAST_MEDIA_BYTES, {
    logger: logger.child({ module: "super-owner-broadcast" }),
    reuploadRequest: context.socket.updateMediaMessage,
    errorMessage: "Ukuran media broadcast maksimal 25 MB.",
  });

  return {
    type: target.type === "video" ? "video" : "image",
    buffer,
    mimetype: target.mimetype,
  };
}

async function handleBroadcast(context: CommandContext): Promise<void> {
  if (!(await ensureSuperOwner(context))) return;

  try {
    const media = await extractBroadcastMedia(context);
    const result = await superOwnerBroadcastService.executeBroadcast({
      socket: context.socket,
      actorJid: context.senderUserJid,
      rawArgsText: context.argsText,
      quotedText: context.quoted?.text,
      media,
    });

    const mediaLabel =
      result.mediaType === "image"
        ? "Foto + Caption"
        : result.mediaType === "video"
          ? "Video + Caption"
          : "Teks";
    const lines = [
      "*[ LAPORAN BROADCAST SUPER OWNER ]*",
      "",
      `Target: ${result.targetScope}`,
      `Format: ${result.rawMode ? "Polos (-raw)" : "Pengumuman Resmi"}`,
      `HideTag: ${result.hideTag ? "ON" : "OFF"}`,
      `Konten: ${mediaLabel}`,
      `Terkirim: *${String(result.sentCount)} / ${String(result.totalTargets)}* grup`,
    ];

    if (result.failedTargets.length > 0) {
      lines.push(
        `Gagal: ${String(result.failedTargets.length)} grup`,
        ...result.failedTargets.map((f) => `- ${f.tenantCode} (${f.name})`),
      );
    }

    await context.reply(lines.join("\n"));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Broadcast gagal diproses."));
  }
}

export const superOwnerBroadcastCommands: CommandDefinition[] = [
  {
    name: "bc",
    aliases: ["broadcast", "bcgrup", "broadcastgrup"],
    execute: handleBroadcast,
  },
];
