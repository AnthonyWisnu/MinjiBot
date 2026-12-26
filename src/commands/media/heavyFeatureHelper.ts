import type { HeavyFeatureType } from "@prisma/client";

import { logger } from "../../config/logger";
import { identityResolverService } from "../../services/identity/identityResolver.service";
import {
  heavyFeatureLimitService,
  InsufficientLimitError,
} from "../../services/member/heavyFeatureLimit.service";
import { heavyFeatureAccessService } from "../../services/quota/heavyFeatureAccess.service";
import { tenantFeatureService } from "../../services/tenant/tenantFeature.service";
import type { CommandContext } from "../../types/command";

export interface LimitReservation {
  groupJid: string;
  userJid: string;
  feature: HeavyFeatureType;
  correlationId: string;
}

export type ResolvedFeatureAccess = { skip: true } | { skip: false; reservation: LimitReservation };

export async function resolveFeatureAccess(
  context: CommandContext,
  feature: HeavyFeatureType,
): Promise<ResolvedFeatureAccess | null> {
  const access = await heavyFeatureAccessService.resolveAccess(context);
  if (!access.allowed) {
    context.markFailed?.("rejected");
    await context.reply(access.message);
    return null;
  }
  if (access.skipLimit) {
    return { skip: true };
  }

  let resolvedGroupJid = access.groupJid;
  let resolvedUserJid = access.userJid;

  if (resolvedGroupJid === "PRIVATE") {
    const options = {
      senderAltJids: context.senderAltJids,
      isFeatureEnabled: (groupJid: string, featureKey: Parameters<typeof tenantFeatureService.isFeatureEnabled>[1]) =>
        tenantFeatureService.isFeatureEnabled(groupJid, featureKey),
      isGroupMember:
        typeof (context.socket as { groupMetadata?: unknown } | undefined)?.groupMetadata === "function"
          ? (groupJid: string) =>
              identityResolverService.isGroupMember(context.socket, groupJid, access.userJid, context.senderAltJids)
          : undefined,
    };

    const target = typeof heavyFeatureLimitService.resolvePrivateChatReservationTarget === "function"
      ? await heavyFeatureLimitService.resolvePrivateChatReservationTarget(access.userJid, feature, options)
      : null;

    if (target) {
      resolvedGroupJid = target.groupJid;
      resolvedUserJid = target.userJid;
    } else {
      const fallbackGroup = await heavyFeatureLimitService.resolvePrivateChatGroupJid(access.userJid, feature, options);
      if (!fallbackGroup) {
        context.markFailed?.("rejected");
        await context.reply(
          `${heavyFeatureLimitService.getInsufficientLimitMessage()}\n\n_Catatan: Di DM, fitur hanya bisa dipakai jika kamu masih anggota grup aktif yang mengaktifkan fitur tersebut._`,
        );
        return null;
      }
      resolvedGroupJid = fallbackGroup;
    }
  }

  return {
    skip: false,
    reservation: {
      groupJid: resolvedGroupJid,
      userJid: resolvedUserJid,
      feature,
      correlationId: heavyFeatureLimitService.newCorrelationId(),
    },
  };
}

export async function reserveFeatureLimit(
  context: CommandContext,
  reservation: LimitReservation,
): Promise<boolean> {
  try {
    await heavyFeatureLimitService.reserve(reservation);
    return true;
  } catch (error: unknown) {
    if (error instanceof InsufficientLimitError) {
      context.markFailed?.("rejected");
      await context.reply(heavyFeatureLimitService.getInsufficientLimitMessage());
    } else {
      context.markFailed?.("error");
      logger.error(
        { err: error, correlationId: reservation.correlationId, groupJid: reservation.groupJid, userJid: reservation.userJid },
        "Failed to reserve heavy feature limit",
      );
      await context.reply("Gagal memeriksa saldo limit. Silakan coba lagi.");
    }
    return false;
  }
}

async function settleLimitWithRetry(
  action: "consume" | "refund",
  reservation: LimitReservation,
): Promise<void> {
  for (let attempts = 1; attempts <= 3; attempts += 1) {
    try {
      if (action === "consume") await heavyFeatureLimitService.consume(reservation);
      else await heavyFeatureLimitService.refund(reservation);
      return;
    } catch (err: unknown) {
      if (attempts >= 3) {
        logger.error(
          { err, correlationId: reservation.correlationId, groupJid: reservation.groupJid, userJid: reservation.userJid },
          `Failed to settle heavy feature limit (${action})`,
        );
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
}

export function consumeFeatureLimit(reservation: LimitReservation): Promise<void> {
  return settleLimitWithRetry("consume", reservation);
}

export function refundFeatureLimit(reservation: LimitReservation): Promise<void> {
  return settleLimitWithRetry("refund", reservation);
}

export async function runReservedFeatureTask<T>(
  context: CommandContext,
  access: ResolvedFeatureAccess,
  task: () => Promise<T>,
): Promise<T | null> {
  if (access.skip) {
    return task();
  }
  const reserved = await reserveFeatureLimit(context, access.reservation);
  if (!reserved) {
    return null;
  }
  try {
    const result = await task();
    await consumeFeatureLimit(access.reservation);
    return result;
  } catch (err) {
    await refundFeatureLimit(access.reservation);
    throw err;
  }
}

export async function executeWithHeavyFeatureLimit<T>(
  context: CommandContext,
  feature: HeavyFeatureType,
  task: () => Promise<T>,
): Promise<T | null> {
  const access = await resolveFeatureAccess(context, feature);
  if (!access) {
    return null;
  }
  return runReservedFeatureTask(context, access, task);
}
