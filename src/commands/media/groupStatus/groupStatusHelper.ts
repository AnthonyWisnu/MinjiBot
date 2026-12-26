import type { AnyMessageContent } from "@whiskeysockets/baileys";

import { logger } from "../../../config/logger";
import { AppUserError } from "../../../errors/appUserError";
import { identityResolverService } from "../../../services/identity/identityResolver.service";
import { audioEffectService } from "../../../services/media/audioEffect.service";
import { prepareMobileVideoBuffer } from "../../../services/media/downloaders/downloader.utils";
import type { CommandContext } from "../../../types/command";
import { downloadBoundedMediaBuffer } from "../../../utils/boundedMediaDownload";
import { extractContactCandidateJids } from "../../../utils/jid";
import { resolveMediaTarget } from "../../../utils/mediaTarget";

const MAX_STATUS_MEDIA_BYTES = 15 * 1024 * 1024;

export async function buildStatusPayload(
  context: CommandContext,
): Promise<AnyMessageContent | null> {
  const captionText = context.argsText.trim();
  const target = resolveMediaTarget(context, ["image", "video", "audio"]);

  if (target) {
    if (target.fileLength && target.fileLength > MAX_STATUS_MEDIA_BYTES) {
      throw new AppUserError("Ukuran media status maksimal 15 MB.");
    }

    const buffer = await downloadBoundedMediaBuffer(target.message, MAX_STATUS_MEDIA_BYTES, {
      logger: logger.child({ module: "group-status-download" }),
      reuploadRequest: context.socket.updateMediaMessage,
      errorMessage: "Ukuran media status maksimal 15 MB.",
    });
    if (buffer.byteLength > MAX_STATUS_MEDIA_BYTES) {
      throw new AppUserError("Ukuran media status maksimal 15 MB.");
    }

    if (target.type === "image") {
      return {
        image: buffer,
        caption: captionText || undefined,
      };
    }

    if (target.type === "video") {
      const normalizedVideo = await prepareMobileVideoBuffer(buffer, "sw-video");
      return {
        video: normalizedVideo,
        mimetype: "video/mp4",
        caption: captionText || undefined,
      };
    }

    const normalizedAudio = await audioEffectService.applyEffect(buffer, "tovn");
    logger.info(
      {
        sourceMime: target.mimetype ?? "unknown",
        inputBytes: buffer.byteLength,
        outputBytes: normalizedAudio.buffer.byteLength,
      },
      "Audio status (.sw/.upsw) dinormalisasi ke OGG Opus 48kHz mono",
    );
    return {
      audio: normalizedAudio.buffer,
      mimetype: "audio/ogg; codecs=opus",
      ptt: true,
    };
  }

  if (captionText.length > 0) {
    return {
      text: captionText,
    };
  }

  return null;
}

export async function canPostGroupStatus(context: CommandContext): Promise<boolean> {
  if (
    context.role === "SUPER_OWNER" ||
    context.role === "TENANT_OWNER" ||
    context.role === "TENANT_ADMIN"
  ) {
    return true;
  }

  return identityResolverService.isGroupAdmin(
    context.socket,
    context.chatJid,
    context.senderUserJid,
    context.senderAltJids,
  );
}

export async function resolveBotStatusRecipients(context: CommandContext): Promise<string[]> {
  let statusJidList: string[] = [];
  if (context.isGroup) {
    const metadata = await identityResolverService.getGroupMetadata(
      context.socket,
      context.chatJid,
    );
    if (metadata?.participants) {
      statusJidList = [
        ...new Set(metadata.participants.flatMap((p) => extractContactCandidateJids(p))),
      ];
    }
  }
  if (statusJidList.length === 0) {
    return [context.senderUserJid];
  }
  return statusJidList;
}
