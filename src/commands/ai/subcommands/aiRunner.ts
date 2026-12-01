import { downloadMediaMessage } from "@whiskeysockets/baileys";
import { HeavyFeatureType } from "@prisma/client";

import { logger } from "../../../config/logger";
import {
  AI_MAX_PROMPT_CHARS,
  openRouterService,
  prepareVisionImageDataUrl,
  type AiPersona,
} from "../../../services/ai/openRouter.service";
import type { CommandContext } from "../../../types/command";
import { resolveMediaTarget } from "../../../utils/mediaTarget";
import { extractTextFromMessageContent } from "../../../utils/messageText";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { executeWithHeavyFeatureLimit } from "../../media/heavyFeatureHelper";

const MAX_VISION_IMAGE_BYTES = 10 * 1024 * 1024;

export function resolveAiPrompt(context: CommandContext, maxChars = AI_MAX_PROMPT_CHARS): string {
  const userText = context.argsText.trim();
  const quotedText = (
    context.quoted?.text ?? extractTextFromMessageContent(context.quoted?.message)
  ).trim();

  if (userText && quotedText) {
    const combined = `${userText}\n\nKonteks pesan yang dibalas:\n${quotedText}`;
    return combined.length > maxChars ? `${combined.slice(0, maxChars - 3)}...` : combined;
  }

  const chosen = userText || quotedText;
  return chosen.length > maxChars ? `${chosen.slice(0, maxChars - 3)}...` : chosen;
}

export async function runOpenRouterWithLimit(
  context: CommandContext,
  options: {
    persona: AiPersona;
    prompt: string;
    headerTitle?: string;
    imageDataUrl?: string;
    maxPromptChars?: number;
    mentions?: string[];
  },
): Promise<void> {
  const quotaScopeJid = context.isGroup ? context.chatJid : `private:${context.senderUserJid}`;
  const bypassCooldown = context.role === "SUPER_OWNER";

  try {
    openRouterService.validateBeforeLimitReserve({
      groupJid: quotaScopeJid,
      userJid: context.senderUserJid,
      prompt: options.prompt,
      maxPromptChars: options.maxPromptChars,
      bypassCooldown,
    });

    const result = await executeWithHeavyFeatureLimit(
      context,
      HeavyFeatureType.AI_CHAT,
      async () =>
        openRouterService.ask({
          groupJid: quotaScopeJid,
          userJid: context.senderUserJid,
          prompt: options.prompt,
          persona: options.persona,
          imageDataUrl: options.imageDataUrl,
          maxPromptChars: options.maxPromptChars,
          bypassCooldown,
        }),
    );

    if (!result) return;

    if (options.persona === "simi") {
      await context.reply(result.answer, { mentions: options.mentions });
      return;
    }

    const header = options.headerTitle ?? "*── [ MINJI AI ] ──*";
    await context.reply(
      [
        header,
        "",
        result.answer,
        "",
        `_Kuota AI hari ini: ${String(result.remainingGroupQuota)}/${String(result.dailyQuotaLimit)}_`,
      ].join("\n"),
      { mentions: options.mentions },
    );
  } catch (error: unknown) {
    await context.reply(
      formatUserSafeError(error, "AI sedang tidak bisa merespons saat ini. Coba lagi sebentar ya."),
    );
  }
}

export async function extractOptionalVisionImage(
  context: CommandContext,
): Promise<string | undefined> {
  const target = resolveMediaTarget(context, ["image"]);
  if (!target) return undefined;

  if (target.fileLength && target.fileLength > MAX_VISION_IMAGE_BYTES) {
    throw new Error("Ukuran foto terlalu besar untuk dibaca AI (maksimal 10 MB).");
  }

  const rawBuffer = await downloadMediaMessage(
    target.message,
    "buffer",
    {},
    {
      logger: logger.child({ module: "ai-vision-download" }),
      reuploadRequest: context.socket.updateMediaMessage,
    },
  );
  if (rawBuffer.byteLength > MAX_VISION_IMAGE_BYTES) {
    throw new Error("Ukuran foto terlalu besar untuk dibaca AI (maksimal 10 MB).");
  }

  return prepareVisionImageDataUrl(rawBuffer);
}
