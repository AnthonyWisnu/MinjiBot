import { SEASON_CATEGORIES, type SeasonBadgeEntry, type SeasonCategory } from "./season.types";

export interface SeasonProfileState {
  legacyStars: number;
  permanentAlbum: Record<string, number>;
  seasonBadges: SeasonBadgeEntry[];
}

export function parseSeasonProfileState(raw: Record<string, unknown> = {}): SeasonProfileState {
  const album = raw.permanentAlbum;
  return {
    legacyStars: nonnegativeInt(raw.legacyStars),
    permanentAlbum:
      album && typeof album === "object" && !Array.isArray(album)
        ? Object.fromEntries(
            Object.entries(album)
              .map(([key, value]) => [key, nonnegativeInt(value)] as const)
              .filter(([, value]) => value > 0),
          )
        : {},
    seasonBadges: Array.isArray(raw.seasonBadges)
      ? raw.seasonBadges.filter(isSeasonBadgeEntry).map((badge) => ({ ...badge }))
      : [],
  };
}

export function getLegacyStarXpBonusPercent(
  state: Pick<SeasonProfileState, "legacyStars">,
): number {
  return Math.min(5, state.legacyStars);
}

function nonnegativeInt(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : 0;
}

function isSeasonBadgeEntry(value: unknown): value is SeasonBadgeEntry {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const badge = value as Record<string, unknown>;
  return (
    nonnegativeInt(badge.seasonNumber) > 0 &&
    typeof badge.seasonName === "string" &&
    (badge.scope === "GLOBAL" || badge.scope === "GROUP") &&
    SEASON_CATEGORIES.includes(badge.category as SeasonCategory) &&
    nonnegativeInt(badge.rank) > 0 &&
    typeof badge.label === "string" &&
    typeof badge.awardedAt === "string" &&
    Number.isFinite(Date.parse(badge.awardedAt))
  );
}
