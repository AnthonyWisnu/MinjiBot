import { Prisma, TenantStatus, type SeasonState } from "@prisma/client";

import { AppUserError } from "../../../errors/appUserError";
import { roleGuard } from "../../../guards/roleGuard";
import { INITIAL_LIMIT_BALANCE } from "../../../repositories/groupMemberProfile.repository";
import { seasonRepository, type SeasonRepository } from "../../../repositories/season.repository";
import { getUniqueNormalizedJids, normalizeUserJid } from "../../../utils/jid";
import {
  extractGroupEventStateObject,
  type GroupEventSectionKey,
} from "../../group/groupEventState.store";
import { createDefaultRpgState, parseRpgState, serializeRpgState } from "../../rpg/rpgState";
import { purgeSeasonCaches } from "./seasonCaches";
import { setCachedSeasonResetScope } from "./seasonResetEpoch";
import { captureSeasonSnapshotsInTx } from "./seasonSnapshot.service";
import type { SeasonBadgeEntry, SeasonResetResult } from "./season.types";

export const SEASON_RESET_MONEY_BALANCE = 25_000n;
export const SEASON_RESET_TREASURY_BALANCE = 500_000_000n;
export const AUTO_RESET_ACTOR = "system:season-scheduler";
export const MANUAL_RESET_COOLDOWN_MS = 5 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const SEASONAL_GROUP_SECTIONS: GroupEventSectionKey[] = [
  "politics",
  "lottery",
  "bounties",
  "xpEvent",
  "flashWeather",
  "drops",
  "auction",
];
const CARRYOVER_ACHIEVEMENT_IDS = new Set([
  "aktif_grup",
  "pasangan_sah",
  "sultan_berkelas",
]);

interface SeasonResetOptions {
  now: Date;
  expectedSeasonNumber: number;
  botJids?: Iterable<string>;
  automatic?: boolean;
  confirm?: boolean;
  betaRestart?: boolean;
}

export function isSeasonResetDue(state: SeasonState, now: Date): boolean {
  return (
    state.currentSeasonNumber >= 1 &&
    state.autoResetEnabled &&
    state.endsAt !== null &&
    now >= state.endsAt
  );
}

export function createSeasonEligibilityFilter(botJids: Iterable<string> = []) {
  const excluded = new Set(getUniqueNormalizedJids([...botJids]));
  return (jid: string) => excluded.has(normalizeUserJid(jid)) || roleGuard.isSuperOwner(jid);
}

function resetRpgState(raw: Prisma.JsonValue, badges: SeasonBadgeEntry[], betaRestart = false) {
  if (betaRestart) {
    return serializeRpgState(createDefaultRpgState());
  }
  const state = parseRpgState(raw);
  const album = new Map(Object.entries(state.permanentAlbum));
  for (const [key, count] of Object.entries(state.cards)) {
    album.set(key, Math.min(Number.MAX_SAFE_INTEGER, (album.get(key) ?? 0) + count));
  }

  return serializeRpgState({
    ...createDefaultRpgState(),
    profileTheme: state.profileTheme,
    ownedThemes: state.ownedThemes,
    customTitle: state.customTitle,
    spouseJid: state.spouseJid,
    marriedAt: state.marriedAt,
    dowryAmount: state.dowryAmount,
    npcRomance: { ...state.npcRomance, pendingTicket: null },
    achievements: state.achievements.filter((id) => CARRYOVER_ACHIEVEMENT_IDS.has(id)),
    legacyStars: Math.min(Number.MAX_SAFE_INTEGER, state.legacyStars + state.prestige),
    permanentAlbum: Object.fromEntries(album),
    seasonBadges: [...state.seasonBadges, ...badges],
  });
}

function resetGroupEventState(raw: Prisma.JsonValue): Prisma.InputJsonObject | null {
  const state = extractGroupEventStateObject(raw) as Prisma.JsonObject;
  if (!SEASONAL_GROUP_SECTIONS.some((key) => key in state)) return null;
  for (const key of SEASONAL_GROUP_SECTIONS) Reflect.deleteProperty(state, key);
  return state;
}

export async function resetAllGroupsForNextSeason(
  actorJid: string,
  options: SeasonResetOptions,
  repository: SeasonRepository = seasonRepository,
): Promise<SeasonResetResult | null> {
  const { now, expectedSeasonNumber, automatic, botJids, confirm, betaRestart = false } = options;
  const result = await repository.transaction(async (tx) => {
    const seeded = await repository.getOrCreateState(now, tx);
    await repository.lockStateRow(tx);
    const current = await repository.getOrCreateState(now, tx);
    if (current.currentSeasonNumber !== expectedSeasonNumber) {
      if (automatic) return null;
      throw new AppUserError("Season sudah berganti. Periksa status Season sebelum mereset lagi.");
    }
    if (automatic && !isSeasonResetDue(current, now)) return null;
    if (
      !automatic &&
      !confirm &&
      !betaRestart &&
      seeded.currentSeasonNumber >= 1 &&
      seeded.lastResetAt &&
      now.getTime() - seeded.lastResetAt.getTime() < MANUAL_RESET_COOLDOWN_MS
    ) {
      throw new AppUserError(
        "Season baru saja direset kurang dari 5 menit yang lalu. Tunggu sebentar atau tambahkan konfirmasi.",
      );
    }

    const currentSeasonNumber = betaRestart ? 1 : current.currentSeasonNumber + 1;
    const season = await repository.updateState(
      {
        currentSeasonNumber,
        seasonName: `Season ${String(currentSeasonNumber)}`,
        startedAt: now,
        endsAt: new Date(now.getTime() + current.durationDays * DAY_MS),
        lastResetAt: now,
        lastResetBy: actorJid,
        globalEventState: Prisma.DbNull,
      },
      tx,
    );
    if (betaRestart) {
      await repository.clearBetaArchives(tx);
    }
    const badges = betaRestart
      ? new Map<string, SeasonBadgeEntry[]>()
      : await captureSeasonSnapshotsInTx(
          repository,
          tx,
          current,
          now,
          createSeasonEligibilityFilter(botJids),
        );

    const profiles = await repository.listProfileStates(tx);
    if (!betaRestart) {
      await repository.refundReservedLimits(profiles, tx);
    }
    const { count: profilesReset } = await repository.resetProfileBalances(
      SEASON_RESET_MONEY_BALANCE,
      tx,
      betaRestart
        ? { fullBetaWipe: true, defaultLimitBalance: INITIAL_LIMIT_BALANCE }
        : undefined,
    );
    const profileStateUpdates = profiles.flatMap((profile) => {
      const earnedBadges = badges.get(profile.id) ?? [];
      if (profile.rpgState === null && earnedBadges.length === 0) return [];
      return [{ id: profile.id, rpgState: resetRpgState(profile.rpgState, earnedBadges, betaRestart) }];
    });
    await repository.updateProfileStatesBatch(profileStateUpdates, tx);

    const groups = await repository.listGroupStates(tx);
    const { count: groupsReset } = await repository.resetGroups(SEASON_RESET_TREASURY_BALANCE, tx);
    const groupEventUpdates = groups.flatMap((group) => {
      const state = resetGroupEventState(group.groupEventState);
      return state ? [{ groupJid: group.groupJid, groupEventState: state }] : [];
    });
    await repository.updateGroupEventsBatch(groupEventUpdates, tx);

    const { count: clansReset } = await repository.resetClans(tx);
    const { count: codesDeleted } = await repository.deleteRedeemCodes(tx);
    return {
      previousSeasonNumber: current.currentSeasonNumber,
      season,
      archived: !betaRestart && current.currentSeasonNumber >= 1,
      betaRestart,
      profilesReset,
      groupsReset,
      clansReset,
      codesDeleted,
      activeGroupJids: groups
        .filter(
          (group) =>
            group.status === TenantStatus.ACTIVE &&
            !group.isBlocked &&
            (group.expiresAt === null || group.expiresAt > now),
        )
        .map((group) => group.groupJid),
    };
  });

  if (result) {
    setCachedSeasonResetScope(result.season.currentSeasonNumber, result.season.lastResetAt);
    purgeSeasonCaches();
  }
  return result;
}
