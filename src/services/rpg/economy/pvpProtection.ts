import { AppUserError } from "../../../errors/appUserError";
import { formatRemainingDuration } from "../../../utils/currency";
import { getRemainingCooldownMs, withUpdatedCooldown, type MemberRpgState } from "../rpgState";

const TARGET_PROTECTION_MS = 90 * 60 * 1000;
const TARGET_PROTECTION_KEY = "pvp_target";
const MAX_LEVEL_GAP = 30;

export function assertPvpTargetAllowed(
  attackerLevel: number,
  targetLevel: number,
  state: MemberRpgState,
  nowMs: number,
): void {
  if (Math.abs(attackerLevel - targetLevel) > MAX_LEVEL_GAP) {
    const gap = Math.abs(attackerLevel - targetLevel);
    throw new AppUserError(
      `Selisih level antarpemain maksimal ${String(MAX_LEVEL_GAP)} untuk aksi ini.\nProgres saat ini: Kamu Lv.${String(attackerLevel)}, target Lv.${String(targetLevel)} (selisih ${String(gap)}/${String(MAX_LEVEL_GAP)}).`,
    );
  }
  const remaining = getRemainingCooldownMs(
    state,
    TARGET_PROTECTION_KEY,
    TARGET_PROTECTION_MS,
    nowMs,
  );
  if (remaining > 0) {
    throw new AppUserError(
      `Target sedang dilindungi selama ${formatRemainingDuration(remaining)} lagi.`,
    );
  }
}

export function protectPvpTarget(state: MemberRpgState, nowMs: number): MemberRpgState {
  return withUpdatedCooldown(state, TARGET_PROTECTION_KEY, nowMs);
}
