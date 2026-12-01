import type { GroupMemberProfile } from "@prisma/client";
import { roleGuard } from "../../../guards/roleGuard";
import { resolveEffectiveLevel } from "../../member/level.service";
import type { RandomProvider } from "../../member/randomProvider";
import { WORLD_BOSS_CATALOG, type WorldBossSpec } from "./raid.catalog";

const ACTIVE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const MIN_EFFECTIVE_ACTIVE_PLAYERS = 4;

export function selectAndScaleWorldBossSpec(
  allProfiles: readonly GroupMemberProfile[],
  random: RandomProvider,
  nowMs: number,
): WorldBossSpec {
  const activePlayers = allProfiles.filter(
    (p) =>
      !roleGuard.isSuperOwner(p.userJid) &&
      (p.experience > 0 || resolveEffectiveLevel(p) > 1 || nowMs - p.lastActiveAt.getTime() <= ACTIVE_WINDOW_MS),
  );
  const effectiveActive = Math.max(MIN_EFFECTIVE_ACTIVE_PLAYERS, activePlayers.length);
  const avgLevel =
    activePlayers.length > 0
      ? Math.round(
          activePlayers.reduce((sum, p) => sum + resolveEffectiveLevel(p), 0) / activePlayers.length,
        )
      : 10;

  let minIdx = 0;
  let maxIdx = 1;
  if (avgLevel >= 170) {
    minIdx = 3;
    maxIdx = WORLD_BOSS_CATALOG.length - 1;
  } else if (avgLevel >= 110) {
    minIdx = 2;
    maxIdx = Math.min(4, WORLD_BOSS_CATALOG.length - 1);
  } else if (avgLevel >= 60) {
    minIdx = 1;
    maxIdx = Math.min(3, WORLD_BOSS_CATALOG.length - 1);
  } else if (avgLevel >= 25) {
    minIdx = 0;
    maxIdx = Math.min(2, WORLD_BOSS_CATALOG.length - 1);
  }

  const chosenIdx = random.intBetween(minIdx, maxIdx);
  const baseSpec = WORLD_BOSS_CATALOG[chosenIdx] ?? WORLD_BOSS_CATALOG[0];
  if (!baseSpec) {
    throw new Error("WORLD_BOSS_CATALOG tidak boleh kosong.");
  }

  // Expected damage per hit scales smoothly with group average level (~450..2600)
  const expectedHit = Math.max(450, Math.min(2_600, 400 + avgLevel * 12));
  const rawScaledHp = Math.round(effectiveActive * expectedHit * 3.5);
  const minHp = Math.max(6_000, Math.round(baseSpec.maxHp * 0.1));
  const maxHpCap = Math.max(baseSpec.maxHp * 2, 500_000);
  const clampedHp = Math.max(minHp, Math.min(maxHpCap, rawScaledHp));
  const roundedHp = Math.max(5_000, Math.round(clampedHp / 500) * 500);

  return {
    ...baseSpec,
    maxHp: roundedHp,
  };
}
