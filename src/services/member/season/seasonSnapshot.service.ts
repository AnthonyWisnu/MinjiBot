import type { Prisma, SeasonState } from "@prisma/client";

import type { PrismaTransactionClient } from "../../../repositories/prismaClient";
import type { SeasonRepository } from "../../../repositories/season.repository";
import { parseClanMembers } from "../../../repositories/groupClan.repository";
import { formatMaskedGlobalIdentity } from "../../../utils/displayName";
import { normalizeUserJid } from "../../../utils/jid";
import { computeMemberNetWorthBreakdown, createNetWorthMarketSnapshot } from "../../rpg/netWorth";
import { resolveEffectiveLevel } from "../level.service";
import {
  SEASON_CATEGORIES,
  type SeasonBadgeEntry,
  type SeasonCategory,
  type SeasonLeaderboardEntry,
} from "./season.types";

type Candidates = Awaited<ReturnType<SeasonRepository["getLeaderboardCandidates"]>>;
type BadgeAwards = Map<string, SeasonBadgeEntry[]>;

export const MIN_GLOBAL_GROUP_ACTIVE_PLAYERS = 5;

interface Competitor {
  subjectId: string;
  displayLabel: string;
  groupJid: string;
  groupName: string | null;
  excludedFromGlobal: boolean;
  groupActivePlayerCount: number;
  scores: Partial<Record<SeasonCategory, bigint>>;
  tiebreakers: bigint[];
  profileIds: string[];
}

export function buildSeasonStandings(
  candidates: Candidates,
  now: Date,
  isExcluded: (jid: string) => boolean,
) {
  const market = createNetWorthMarketSnapshot(now);
  const activeProfiles = candidates.profiles.filter((profile) => !isExcluded(profile.userJid));
  const groupActiveCounts = new Map<string, number>();
  for (const profile of activeProfiles) {
    groupActiveCounts.set(profile.groupJid, (groupActiveCounts.get(profile.groupJid) ?? 0) + 1);
  }
  const globalPlayerCount = activeProfiles.filter(
    (profile) =>
      !profile.tenantGroup.excludedFromGlobal &&
      (groupActiveCounts.get(profile.groupJid) ?? 0) >= MIN_GLOBAL_GROUP_ACTIVE_PLAYERS,
  ).length;
  const profileIds = new Map(
    activeProfiles.map((profile) => [
      `${profile.groupJid}:${normalizeUserJid(profile.userJid)}`,
      profile.id,
    ]),
  );

  const competitors: Competitor[] = activeProfiles.map((profile) => {
    const { netWorth, state } = computeMemberNetWorthBreakdown(profile, now, market);
    const subjectId = normalizeUserJid(profile.userJid);
    return {
      groupJid: profile.groupJid,
      groupName: profile.tenantGroup.name,
      excludedFromGlobal: profile.tenantGroup.excludedFromGlobal,
      groupActivePlayerCount: groupActiveCounts.get(profile.groupJid) ?? 0,
      subjectId,
      displayLabel: formatMaskedGlobalIdentity(subjectId, profile.displayName),
      scores: {
        NET_WORTH: netWorth,
        LEVEL: BigInt(resolveEffectiveLevel(profile)),
        EXPERIENCE: BigInt(profile.experience),
        BOSS_DAMAGE: BigInt(state.bossDamageTotal),
        GAMES_WON: BigInt(profile.totalGamesWon),
      },
      tiebreakers: [BigInt(profile.experience), netWorth],
      profileIds: [profile.id],
    };
  });

  for (const clan of candidates.clans) {
    const members = new Set(
      [clan.leaderJid, ...parseClanMembers(clan.memberJids)].map(normalizeUserJid),
    );
    const clanProfileIds = [...members].flatMap((jid) => {
      const id = profileIds.get(`${clan.groupJid}:${jid}`);
      return id ? [id] : [];
    });
    if (clanProfileIds.length === 0) continue;
    competitors.push({
      groupJid: clan.groupJid,
      groupName: clan.tenantGroup.name,
      excludedFromGlobal: clan.tenantGroup.excludedFromGlobal,
      groupActivePlayerCount: groupActiveCounts.get(clan.groupJid) ?? 0,
      subjectId: `${clan.groupJid}:${clan.slug}`,
      displayLabel: clan.name,
      scores: { CLAN: BigInt(clan.warWins) },
      tiebreakers: [BigInt(clan.level), clan.treasuryBalance],
      profileIds: clanProfileIds,
    });
  }

  return { competitors, totalPlayers: globalPlayerCount };
}

function compareScore(a: bigint, b: bigint): number {
  if (a === b) return 0;
  return a > b ? -1 : 1;
}

export function rankSeasonCategory(
  competitors: Competitor[],
  category: SeasonCategory,
  seasonNumber: number,
  groupJid: string | null = null,
) {
  const pool = groupJid
    ? competitors
    : competitors.filter(
        (c) =>
          !c.excludedFromGlobal && c.groupActivePlayerCount >= MIN_GLOBAL_GROUP_ACTIVE_PLAYERS,
      );
  const ranked = pool
    .flatMap((competitor) => {
      const score = competitor.scores[category];
      if (score === undefined) return [];
      if (
        score <= 0n &&
        (category === "BOSS_DAMAGE" || category === "GAMES_WON" || category === "CLAN")
      ) {
        return [];
      }
      return [{ competitor, score }];
    })
    .sort(
      (a, b) =>
        compareScore(a.score, b.score) ||
        compareScore(a.competitor.tiebreakers[0] ?? 0n, b.competitor.tiebreakers[0] ?? 0n) ||
        compareScore(a.competitor.tiebreakers[1] ?? 0n, b.competitor.tiebreakers[1] ?? 0n) ||
        a.competitor.subjectId.localeCompare(b.competitor.subjectId) ||
        a.competitor.groupJid.localeCompare(b.competitor.groupJid),
    );

  const seen = new Set<string>();
  const rankedEntries: { entry: SeasonLeaderboardEntry; competitor: Competitor }[] = [];
  for (const { competitor, score } of ranked) {
    if (seen.has(competitor.subjectId)) continue;
    seen.add(competitor.subjectId);
    rankedEntries.push({
      competitor,
      entry: {
        seasonNumber,
        scope: groupJid ? "GROUP" : "GLOBAL",
        scopeKey: groupJid ?? "GLOBAL",
        groupJid: groupJid ?? competitor.groupJid,
        groupName: competitor.groupName,
        category,
        rank: rankedEntries.length + 1,
        subjectId: competitor.subjectId,
        displayLabel: competitor.displayLabel,
        score,
      },
    });
    if (rankedEntries.length === (groupJid ? 3 : 10)) break;
  }
  return rankedEntries;
}

export async function captureSeasonSnapshotsInTx(
  repository: SeasonRepository,
  tx: PrismaTransactionClient,
  season: SeasonState,
  now: Date,
  isExcluded: (jid: string) => boolean,
): Promise<BadgeAwards> {
  const awards: BadgeAwards = new Map();
  if (season.currentSeasonNumber === 0) return awards;

  const candidates = await repository.getLeaderboardCandidates(now, tx, {
    includeExcludedGroups: true,
  });
  const { competitors, totalPlayers } = buildSeasonStandings(candidates, now, isExcluded);
  const byGroup = new Map<string, Competitor[]>();
  for (const competitor of competitors) {
    const members = byGroup.get(competitor.groupJid) ?? [];
    members.push(competitor);
    byGroup.set(competitor.groupJid, members);
  }

  const globalCompetitors = competitors.filter(
    (c) =>
      !c.excludedFromGlobal && c.groupActivePlayerCount >= MIN_GLOBAL_GROUP_ACTIVE_PLAYERS,
  );
  const qualifiedGlobalGroups = new Set(globalCompetitors.map((c) => c.groupJid)).size;
  const snapshots: Prisma.SeasonLeaderboardSnapshotCreateManyInput[] = [];
  for (const category of SEASON_CATEGORIES) {
    const rankings = [
      ...rankSeasonCategory(globalCompetitors, category, season.currentSeasonNumber),
      ...[...byGroup].flatMap(([groupJid, members]) =>
        rankSeasonCategory(members, category, season.currentSeasonNumber, groupJid),
      ),
    ];
    for (const { entry, competitor } of rankings) {
      snapshots.push({ ...entry, metadata: { sourceGroupJid: competitor.groupJid } });
      if (entry.rank > (entry.scope === "GLOBAL" ? 3 : 1)) continue;
      const scopeLabel = entry.scope === "GLOBAL" ? "Global" : "Grup";
      const categoryLabelMap: Record<string, string> = {
        NET_WORTH: "Sultan",
        LEVEL: "Level",
        XP: "XP",
        BOSS_DAMAGE: "Raid Boss",
        GAMES_WON: "Juara Game",
        CLAN: "Geng",
      };
      const catLabel = categoryLabelMap[entry.category] ?? entry.category;
      const badge: SeasonBadgeEntry = {
        seasonNumber: entry.seasonNumber,
        seasonName: season.seasonName,
        scope: entry.scope,
        category: entry.category,
        rank: entry.rank,
        label: `${season.seasonName} · ${scopeLabel} ${catLabel} #${String(entry.rank)}`,
        awardedAt: now.toISOString(),
      };
      for (const id of competitor.profileIds) {
        const badges = awards.get(id) ?? [];
        badges.push(badge);
        awards.set(id, badges);
      }
    }
  }

  await repository.createArchive(
    {
      seasonNumber: season.currentSeasonNumber,
      seasonName: season.seasonName,
      startedAt: season.startedAt,
      endedAt: now,
      totalGroups: qualifiedGlobalGroups,
      totalPlayers,
      summaryStats: {
        snapshots: snapshots.length,
        awardedProfiles: awards.size,
        totalNetWorth: globalCompetitors
          .reduce((sum, row) => sum + (row.scores.NET_WORTH ?? 0n), 0n)
          .toString(),
      },
    },
    snapshots,
    tx,
  );
  return awards;
}
