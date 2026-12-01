import type { GroupMemberProfile } from "@prisma/client";

import { formatRemainingDuration } from "../../../utils/currency";
import type { CoupleStatusResult } from "./couple.types";

export function buildCoupleStatus(
  userJid: string,
  profile: GroupMemberProfile | null,
  now: Date,
): CoupleStatusResult {
  if (!profile?.partnerJid) {
    return { userJid, partnerJid: null, partnerSince: null, durationText: null };
  }
  const durationText = profile.partnerSince
    ? formatRemainingDuration(Math.max(1000, now.getTime() - profile.partnerSince.getTime()))
    : "baru saja";
  return {
    userJid,
    partnerJid: profile.partnerJid,
    partnerSince: profile.partnerSince,
    durationText,
  };
}
