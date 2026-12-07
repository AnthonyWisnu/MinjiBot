import type { GroupMemberProfile } from "@prisma/client";

import { InvalidAmountError } from "../../../types/memberEconomy";
import { formatRemainingDuration, formatRupiah } from "../../../utils/currency";
import { resolveEffectiveLevel } from "../../member/level.service";
import { getPendingWealthTax, parseRpgState } from "../rpgState";

export const P2P_MIN_LEVEL = 15;
export const P2P_MIN_ACCOUNT_AGE_MS = 24 * 60 * 60 * 1000;
export const P2P_VALUE_TRANSFER_MIN_MESSAGES = 50;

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
  accountLabel = "Akun",
) {
  const state = parseRpgState(profile.rpgState);
  if (state.loan) {
    const total = BigInt(state.loan.principal) + BigInt(state.loan.interest);
    if (total > 0n) {
      throw new InvalidAmountError(
        `${accountLabel === "Akun" ? "Tagihan pinjol aktif" : `${accountLabel} masih memiliki tagihan pinjol aktif`} sebesar ${formatRupiah(total)} yang harus dilunasi lewat .bayarutang sebelum transaksi antarpemain.`,
      );
    }
  }
  const effectiveLevel = resolveEffectiveLevel({
    level: profile.level,
    experience: profile.experience ?? 0,
  });
  const ageRemaining = P2P_MIN_ACCOUNT_AGE_MS - (nowMs - profile.createdAt.getTime());
  if (effectiveLevel < P2P_MIN_LEVEL || ageRemaining > 0) {
    const ageNote =
      ageRemaining > 0 ? `tersisa ${formatRemainingDuration(ageRemaining)} lagi` : "terpenuhi";
    throw new InvalidAmountError(
      `${accountLabel} belum memenuhi syarat transaksi antarpemain. Memerlukan minimal level ${String(P2P_MIN_LEVEL)} dan usia akun grup 24 jam.\nProgres saat ini: Lv.${String(effectiveLevel)}/${String(P2P_MIN_LEVEL)} | Usia akun: ${ageNote}.`,
    );
  }
  return state;
}

export function assertWealthTaxClearForP2p(
  state: { pendingWealthTax?: string },
  accountLabel = "Akun",
): void {
  const pending = getPendingWealthTax(state as Parameters<typeof getPendingWealthTax>[0]);
  if (pending > 0n) {
    throw new InvalidAmountError(
      `${accountLabel} masih memiliki tunggakan pajak kekayaan sebesar ${formatRupiah(pending)}. Lunasi dulu melalui aktivitas ekonomi sebelum transaksi antarpemain.`,
    );
  }
}

export function assertActiveChatForP2pTransfer(
  profile: Pick<GroupMemberProfile, "messageCount">,
  minMessages = P2P_VALUE_TRANSFER_MIN_MESSAGES,
  accountLabel = "Akun",
): void {
  const count = typeof profile.messageCount === "number" ? profile.messageCount : 0;
  if (count < minMessages) {
    throw new InvalidAmountError(
      `${accountLabel} wajib aktif berinteraksi di grup minimal ${String(minMessages)} pesan sebelum melakukan transaksi ini (saat ini: ${String(count)}/${String(minMessages)} pesan).`,
    );
  }
}
