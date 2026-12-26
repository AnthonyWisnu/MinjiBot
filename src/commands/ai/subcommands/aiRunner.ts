import { HeavyFeatureType } from "@prisma/client";

import { AppUserError } from "../../../errors/appUserError";
import { logger } from "../../../config/logger";
import { TenantGroupRepository } from "../../../repositories/tenantGroup.repository";
import {
  AI_MAX_PROMPT_CHARS,
  openRouterService,
  prepareVisionImageDataUrl,
  type AiPersona,
} from "../../../services/ai/openRouter.service";
import type { CommandContext } from "../../../types/command";
import { downloadBoundedMediaBuffer } from "../../../utils/boundedMediaDownload";
import { getIdentityCandidateJids } from "../../../utils/jid";
import { resolveMediaTarget } from "../../../utils/mediaTarget";
import { extractTextFromMessageContent } from "../../../utils/messageText";
import { uiHeader, uiLimitSafeNotice } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  resolveFeatureAccess,
  runReservedFeatureTask,
  type ResolvedFeatureAccess,
} from "../../media/heavyFeatureHelper";

const MAX_VISION_IMAGE_BYTES = 10 * 1024 * 1024;
const tenantGroupRepository = new TenantGroupRepository();

async function resolveAiQuotaScope(
  context: CommandContext,
  access: ResolvedFeatureAccess,
): Promise<{ quotaScopeJid: string; actingUserJid: string } | null> {
  if (context.isGroup) {
    return { quotaScopeJid: context.chatJid, actingUserJid: context.senderUserJid };
  }
  if (!access.skip) {
    return { quotaScopeJid: access.reservation.groupJid, actingUserJid: access.reservation.userJid };
  }
  if (context.role === "SUPER_OWNER") {
    return { quotaScopeJid: `private:${context.senderUserJid}`, actingUserJid: context.senderUserJid };
  }

  const candidates = getIdentityCandidateJids(context.senderUserJid, context.senderAltJids);
  const ownedGroups = [];
  for (const jid of candidates) {
    ownedGroups.push(...(await tenantGroupRepository.listActiveByOwnerJid(jid)));
  }
  const uniqueGroups = [...new Map(ownedGroups.map((g) => [g.groupJid, g])).values()];
  if (uniqueGroups.length === 0) {
    return null;
  }

  for (const g of uniqueGroups) {
    openRouterService.syncDailyUsageFromTenantState(g.groupJid, g.groupEventState);
  }
  uniqueGroups.sort(
    (a, b) =>
      openRouterService.getRemainingGroupQuota(b.groupJid) -
      openRouterService.getRemainingGroupQuota(a.groupJid),
  );
  const picked = uniqueGroups[0];
  if (!picked) {
    return null;
  }
  return { quotaScopeJid: picked.groupJid, actingUserJid: context.senderUserJid };
}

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
  const bypassCooldown = context.role === "SUPER_OWNER";
  const refundState = { refunded: false };

  try {
    if (!options.prompt.trim()) {
      openRouterService.validateBeforeLimitReserve({
        groupJid: context.isGroup ? context.chatJid : `private:${context.senderUserJid}`,
        userJid: context.senderUserJid,
        prompt: options.prompt,
        maxPromptChars: options.maxPromptChars,
        bypassCooldown,
      });
    }

    const access = await resolveFeatureAccess(context, HeavyFeatureType.AI_CHAT);
    if (!access) return;

    const scope = await resolveAiQuotaScope(context, access);
    if (!scope) {
      context.markFailed?.("rejected");
      await context.reply("Tidak ditemukan grup aktif untuk memproses permintaan AI.");
      return;
    }

    openRouterService.validateBeforeLimitReserve({
      groupJid: scope.quotaScopeJid,
      userJid: scope.actingUserJid,
      prompt: options.prompt,
      maxPromptChars: options.maxPromptChars,
      bypassCooldown,
    });

    const result = await runReservedFeatureTask(context, access, async () => {
      try {
        return await openRouterService.ask({
          groupJid: scope.quotaScopeJid,
          userJid: scope.actingUserJid,
          prompt: options.prompt,
          persona: options.persona,
          imageDataUrl: options.imageDataUrl,
          maxPromptChars: options.maxPromptChars,
          bypassCooldown,
        });
      } catch (err) {
        if (!access.skip) refundState.refunded = true;
        throw err;
      }
    });

    if (!result) return;

    if (options.persona === "simi") {
      await context.reply(result.answer, { mentions: options.mentions ?? [] });
      return;
    }

    const rawTitle = (options.headerTitle ?? "MINJI AI")
      .replace(/^\*\[\s*/, "")
      .replace(/\s*\]\*$/, "")
      .trim();
    await context.reply(
      [
        uiHeader(rawTitle),
        result.answer,
        "",
        `_Kuota AI hari ini: ${String(result.remainingGroupQuota)}/${String(result.dailyQuotaLimit)}_`,
      ].join("\n"),
      { mentions: options.mentions ?? [] },
    );
  } catch (error: unknown) {
    context.markFailed?.("error");
    const errText = formatUserSafeError(
      error,
      "AI sedang tidak bisa merespons saat ini. Silakan coba lagi.",
    );
    await context.reply(refundState.refunded ? `${errText}\n${uiLimitSafeNotice()}` : errText);
  }
}

export async function extractOptionalVisionImage(
  context: CommandContext,
): Promise<string | undefined> {
  const target = resolveMediaTarget(context, ["image"]);
  if (!target) return undefined;

  if (target.fileLength && target.fileLength > MAX_VISION_IMAGE_BYTES) {
    throw new AppUserError("Ukuran foto terlalu besar untuk dibaca AI (maksimal 10 MB).");
  }

  const rawBuffer = await downloadBoundedMediaBuffer(target.message, MAX_VISION_IMAGE_BYTES, {
    logger: logger.child({ module: "ai-vision-download" }),
    reuploadRequest: context.socket.updateMediaMessage,
    errorMessage: "Ukuran foto terlalu besar untuk dibaca AI (maksimal 10 MB).",
  });
  if (rawBuffer.byteLength > MAX_VISION_IMAGE_BYTES) {
    throw new AppUserError("Ukuran foto terlalu besar untuk dibaca AI (maksimal 10 MB).");
  }

  return prepareVisionImageDataUrl(rawBuffer);
}
