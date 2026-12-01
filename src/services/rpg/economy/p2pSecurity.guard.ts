import type { GroupMemberProfile } from "@prisma/client";

import { InvalidAmountError } from "../../../types/memberEconomy";
import { formatRemainingDuration, formatRupiah } from "../../../utils/currency";
import { resolveEffectiveLevel } from "../../member/level.service";
import { parseRpgState } from "../rpgState";

export const P2P_MIN_LEVEL = 15;
export const P2P_MIN_ACCOUNT_AGE_MS = 24 * 60 * 60 * 1000;

export function assertAccountMinAge(
  profile: Pick<GroupMemberProfile, "createdAt">,
  nowMs = Date.now(),
  minAgeMs = P2P_MIN_ACCOUNT_AGE_MS,
): void {
  const remaining = minAgeMs - (nowMs - profile.createdAt.getTime());
  if (remaining > 0) {
    throw new InvalidAmountError(
      `Akun grup harus berusia minimal 24 jam untuk fitur ini (tersisa ${formatRemainingDuration(remaining)} lagi).`,
    );
  }
}

export function assertEligibleForP2pEconomy(
  profile: Pick<GroupMemberProfile, "level" | "createdAt" | "rpgState"> & { experience?: number },
  nowMs = Date.now(),
) {
  const state = parseRpgState(profile.rpgState);
  if (state.loan) {
    const total = BigInt(state.loan.principal) + BigInt(state.loan.interest);
    if (total > 0n) {
      throw new InvalidAmountError(
        `Tagihan pinjol aktif sebesar ${formatRupiah(total)} harus dilunasi lewat .bayarutang sebelum melakukan transaksi P2P.`,
      );
    }
  }
  const effectiveLevel = resolveEffectiveLevel({
    level: profile.level,
    experience: profile.experience ?? 0,
  });
  const ageRemaining = P2P_MIN_ACCOUNT_AGE_MS - (nowMs - profile.createdAt.getTime());
  if (effectiveLevel < P2P_MIN_LEVEL || ageRemaining > 0) {
    const ageNote = ageRemaining > 0 ? `tersisa ${formatRemainingDuration(ageRemaining)} lagi` : "terpenuhi";
    throw new InvalidAmountError(
      `Transaksi antarpemain belum terbuka. Memerlukan minimal level 15 dan usia akun grup 24 jam.\nProgres saat ini: Lv.${String(effectiveLevel)}/${String(P2P_MIN_LEVEL)} | Usia akun: ${ageNote}.`,
    );
  }
  return state;
}
