import type { GlobalRedeemCode, TenantGroup } from "@prisma/client";

import { logger } from "../../config/logger";
import { formatUserSafeError } from "../../utils/userSafeError";
import { buildGlobalRedeemAnnouncementText, parseRewardCratesMap, parseRewardItemsMap } from "./globalRedeem.catalog";
import type {
  BroadcastSocketLike,
  GlobalRedeemBroadcastFailure,
  GlobalRedeemBroadcastReport,
} from "./globalRedeem.types";

const DEFAULT_BROADCAST_DELAY_MS = 450;

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Menyiarkan pengumuman kode redeem event ke daftar grup target dengan hidetag aman per grup.
 * Kegagalan pada satu grup diisolasi agar pengiriman ke grup lain tetap berjalan lancar.
 */
export async function dispatchGlobalRedeemBroadcast(input: {
  socket: BroadcastSocketLike;
  record: GlobalRedeemCode;
  targetGroups: TenantGroup[];
  useHidetag: boolean;
  delayMs?: number;
  sleepFn?: (ms: number) => Promise<void>;
  now?: Date;
}): Promise<GlobalRedeemBroadcastReport> {
  const rewards = {
    limit: input.record.rewardLimit,
    money: input.record.rewardMoney,
    points: input.record.rewardPoints,
    xp: input.record.rewardXp,
    crates: parseRewardCratesMap(input.record.rewardCrates),
    items: parseRewardItemsMap(input.record.rewardItems),
  };

  const announcementText = buildGlobalRedeemAnnouncementText({
    code: input.record.code,
    rewards,
    isMystery: input.record.isMystery,
    maxClaims: input.record.maxClaims,
    claimsUsed: input.record.claimedCount,
    minLevel: input.record.minLevel,
    expiresAt: input.record.expiresAt,
    scope: input.record.scope,
    targetTenantCode: input.record.targetTenantCode,
    now: input.now,
  });

  const delayMs = input.delayMs ?? DEFAULT_BROADCAST_DELAY_MS;
  const sleepFn = input.sleepFn ?? defaultSleep;
  const failures: GlobalRedeemBroadcastFailure[] = [];
  let sentCount = 0;
  let totalMentioned = 0;

  for (let i = 0; i < input.targetGroups.length; i++) {
    const group = input.targetGroups[i];
    if (!group) continue;

    let mentions: string[] | undefined;
    if (input.useHidetag && typeof input.socket.groupMetadata === "function") {
      try {
        const meta = await input.socket.groupMetadata(group.groupJid);
        const ids = meta.participants.map((p) => p.id).filter((id) => id.length > 0);
        if (ids.length > 0) mentions = ids;
      } catch (err: unknown) {
        logger.warn(
          { err, groupJid: group.groupJid, code: input.record.code },
          "Gagal ambil metadata hidetag untuk broadcast kode redeem; lanjut kirim tanpa mention",
        );
      }
    }

    try {
      await input.socket.sendMessage(group.groupJid, {
        text: announcementText,
        ...(mentions ? { mentions } : {}),
      });
      sentCount += 1;
      totalMentioned += mentions?.length ?? 0;
    } catch (err: unknown) {
      const reason = formatUserSafeError(err, "Gagal mengirim pesan ke grup tujuan.");
      failures.push({
        groupJid: group.groupJid,
        tenantCode: group.tenantCode,
        groupName: group.name,
        reason,
      });
      logger.warn(
        { err, groupJid: group.groupJid, code: input.record.code },
        "Gagal mengirim broadcast kode redeem ke grup target",
      );
    }

    if (delayMs > 0 && i < input.targetGroups.length - 1) {
      await sleepFn(delayMs);
    }
  }

  return {
    code: input.record.code,
    totalGroups: input.targetGroups.length,
    sentCount,
    failedCount: failures.length,
    totalMentioned,
    useHidetag: input.useHidetag,
    failures,
  };
}
