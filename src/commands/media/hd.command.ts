import { HeavyFeatureType } from "@prisma/client";

import { env } from "../../config/env";
import { logger } from "../../config/logger";
import { AppUserError } from "../../errors/appUserError";
import { imageEnhanceService } from "../../services/media/imageEnhance.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { downloadBoundedMediaBuffer } from "../../utils/boundedMediaDownload";
import { resolveImageMediaTarget } from "../../utils/mediaTarget";
import { uiLimitSafeNotice, uiUsage } from "../../utils/mobileUi";
import { formatUserSafeError } from "../../utils/userSafeError";
import { resolveFeatureAccess, runReservedFeatureTask } from "./heavyFeatureHelper";

const BYTES_PER_MB = 1024 * 1024;
const HD_OUTPUT_MIMETYPE = "image/jpeg";
const HD_OUTPUT_FILENAME = "minjibot-hd.jpg";

export const hdCommands: CommandDefinition[] = [
  {
    name: "hd",
    execute: handleHd,
  },
];

async function handleHd(context: CommandContext): Promise<void> {
  const refundState = { refunded: false };
  try {
    const target = resolveImageMediaTarget(context);
    if (!target) {
      context.markFailed?.("rejected");
      await context.reply(
        uiUsage("PERJELAS FOTO HD", "Kirim atau balas foto dengan .hd", [
          ".hd",
          ".hd doc (kirim sebagai dokumen)",
        ]),
      );
      return;
    }

    assertImageSizeAllowed(target.fileLength);

    const isDocumentMode = context.args[0]?.toLowerCase() === "doc";
    const featureType = isDocumentMode
      ? HeavyFeatureType.HD_AI_PHOTO_DOCUMENT
      : HeavyFeatureType.HD_AI_PHOTO;

    const access = await resolveFeatureAccess(context, featureType);
    if (!access) return;

    await runReservedFeatureTask(context, access, async () => {
      try {
        const maxBytes = env.HD_MAX_INPUT_MB * BYTES_PER_MB;
        const inputBuffer = await downloadBoundedMediaBuffer(target.message, maxBytes, {
          logger: logger.child({ module: "hd-download" }),
          reuploadRequest: context.socket.updateMediaMessage,
          errorMessage: `Ukuran foto melebihi batas maksimal ${String(env.HD_MAX_INPUT_MB)} MB.`,
        });

        assertImageSizeAllowed(inputBuffer.byteLength);

        const enhancedImage = await imageEnhanceService.enhanceImage(inputBuffer, {
          documentMode: isDocumentMode,
        });

        if (isDocumentMode) {
          await context.socket.sendMessage(
            context.chatJid,
            {
              document: enhancedImage.buffer,
              mimetype: HD_OUTPUT_MIMETYPE,
              fileName: HD_OUTPUT_FILENAME,
            },
            { quoted: context.message },
          );
        } else {
          await context.socket.sendMessage(
            context.chatJid,
            {
              image: enhancedImage.buffer,
              mimetype: HD_OUTPUT_MIMETYPE,
            },
            { quoted: context.message },
          );
        }
      } catch (err) {
        if (!access.skip) refundState.refunded = true;
        throw err;
      }
    });
  } catch (error: unknown) {
    context.markFailed?.("error");
    const errText = formatUserSafeError(error, "Foto gagal diproses. Silakan coba lagi.");
    await context.reply(refundState.refunded ? `${errText}\n${uiLimitSafeNotice()}` : errText);
  }
}

function assertImageSizeAllowed(fileLength: number | undefined): void {
  if (!fileLength) {
    return;
  }

  const maxBytes = env.HD_MAX_INPUT_MB * BYTES_PER_MB;
  if (fileLength > maxBytes) {
    throw new AppUserError(`Ukuran gambar maksimal ${String(env.HD_MAX_INPUT_MB)} MB.`);
  }
}
