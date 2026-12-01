import { AppUserError } from "../../../errors/appUserError";
import { formatRemainingDuration } from "../../../utils/currency";
import { DUNGEON_COOLDOWN_MS } from "../cooldownCatalog";
import {
  getRemainingCooldownMs,
  getRemainingJailMs,
  getRemainingUgdMs,
  type MemberRpgState,
} from "../rpgState";

export function getDungeonMinLevel(hostLevel: number): number {
  if (hostLevel >= 150) return 100;
  if (hostLevel >= 75) return 50;
  if (hostLevel >= 30) return 15;
  return 1;
}

export function validateDungeonParticipant(
  level: number,
  state: MemberRpgState,
  minLevel: number,
  nowMs: number,
): void {
  if (level < minLevel)
    throw new AppUserError(
      `Dungeon ini membutuhkan minimal *Lv.${String(minLevel)}* untuk semua peserta.\nProgres saat ini: Lv.${String(level)}/${String(minLevel)}.`,
    );
  if (getRemainingUgdMs(state, nowMs) > 0 || getRemainingJailMs(state, nowMs) > 0) {
    throw new AppUserError("Peserta di UGD atau penjara belum dapat masuk dungeon.");
  }
  if (state.hp < 20) throw new AppUserError("HP peserta terlalu rendah untuk masuk dungeon.");
  const cd = getRemainingCooldownMs(state, "dungeon", DUNGEON_COOLDOWN_MS, nowMs);
  if (cd > 0)
    throw new AppUserError(`Stamina dungeon masih pulih. Tunggu ${formatRemainingDuration(cd)}.`);
}
