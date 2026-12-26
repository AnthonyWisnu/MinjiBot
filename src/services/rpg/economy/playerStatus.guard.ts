import { AppUserError } from "../../../errors/appUserError";
import { formatRemainingDuration } from "../../../utils/currency";
import { getRemainingJailMs, getRemainingUgdMs, type MemberRpgState } from "../rpgState";

/**
 * Guard terpusat untuk memastikan pemain tidak sedang ditahan di penjara.
 */
export function assertNotInJail(
  state: MemberRpgState,
  nowMs: number,
  actionLabel = "melakukan aksi ini",
): void {
  const jailRem = getRemainingJailMs(state, nowMs);
  if (jailRem > 0) {
    throw new AppUserError(
      `Kamu sedang ditahan di penjara (*${formatRemainingDuration(jailRem)}* lagi) sehingga tidak bisa ${actionLabel}. Tunggu bebas atau ketik *.bebaspenjara*.`,
    );
  }
}

/**
 * Guard terpusat untuk memastikan pemain tidak sedang dirawat di UGD.
 */
export function assertNotInUgd(
  state: MemberRpgState,
  nowMs: number,
  actionLabel = "melakukan aksi ini",
): void {
  const ugdRem = getRemainingUgdMs(state, nowMs);
  if (ugdRem > 0) {
    throw new AppUserError(
      `Kamu sedang dirawat di UGD (*${formatRemainingDuration(ugdRem)}* lagi) sehingga tidak bisa ${actionLabel}. Tunggu pulih, ketik *.bebasugd*, atau gunakan *.pakai elixir*.`,
    );
  }
}

/**
 * Guard terpusat untuk memastikan pemain bebas (tidak di penjara dan tidak di UGD).
 */
export function assertPlayerFree(
  state: MemberRpgState,
  nowMs: number,
  actionLabel = "melakukan aksi ini",
): void {
  assertNotInJail(state, nowMs, actionLabel);
  assertNotInUgd(state, nowMs, actionLabel);
}
