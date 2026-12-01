import type { HeavyFeatureType } from "@prisma/client";

import type { CommandContext } from "../../../types/command";
import {
  extractFirstHttpUrl,
  parseAllowedDownloaderUrl,
  type DownloaderPlatform,
} from "../../../utils/urlValidator";
import {
  consumeFeatureLimit,
  reserveFeatureLimit,
  resolveFeatureAccess,
} from "../heavyFeatureHelper";
import { handleDownloaderFailure } from "./delivery";

export async function resolveDownloaderUrlOrReply(
  context: CommandContext,
  platform: DownloaderPlatform,
  usageMessage: string,
): Promise<URL | null> {
  const rawUrl = extractFirstHttpUrl(context.argsText) ?? context.args[0];
  const parsedUrl = parseAllowedDownloaderUrl(rawUrl, platform);
  if (!parsedUrl) {
    await context.reply(usageMessage);
    return null;
  }
  return parsedUrl;
}

export async function runDownloaderWithLimit<T>(params: {
  context: CommandContext;
  feature: HeavyFeatureType;
  commandName: string;
  label: string;
  url: string;
  formatError: (err: unknown) => string;
  task: () => Promise<T>;
}): Promise<{ ok: true; value: T } | { ok: false }> {
  const access = await resolveFeatureAccess(params.context, params.feature);
  if (access === null) return { ok: false };

  const reservation = access.skip ? null : access.reservation;
  let reserved = false;

  try {
    if (reservation !== null) {
      const ok = await reserveFeatureLimit(params.context, reservation);
      if (!ok) return { ok: false };
      reserved = true;
    }

    const value = await params.task();

    if (reserved && reservation !== null) {
      await consumeFeatureLimit(reservation);
    }

    return { ok: true, value };
  } catch (error: unknown) {
    await handleDownloaderFailure({
      context: params.context,
      commandName: params.commandName,
      label: params.label,
      url: params.url,
      error,
      reserved,
      reservation,
      formatError: params.formatError,
    });
    return { ok: false };
  }
}
