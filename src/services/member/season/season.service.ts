import { AppUserError } from "../../../errors/appUserError";
import { roleGuard } from "../../../guards/roleGuard";
import { seasonRepository, type SeasonRepository } from "../../../repositories/season.repository";
import { normalizeUserJid } from "../../../utils/jid";
import {
  AUTO_RESET_ACTOR,
  createSeasonEligibilityFilter,
  isSeasonResetDue,
  resetAllGroupsForNextSeason,
} from "./seasonReset.service";
import { setCachedSeasonResetScope } from "./seasonResetEpoch";
import { buildSeasonStandings, rankSeasonCategory } from "./seasonSnapshot.service";
import {
  SEASON_CATEGORIES,
  type GlobalLeaderboardQuery,
  type SeasonCategory,
  type SeasonHistoryEntry,
  type SeasonLeaderboardEntry,
  type SeasonOverview,
} from "./season.types";

type Snapshot = Awaited<ReturnType<SeasonRepository["listSnapshots"]>>[number];

function toLeaderboardEntry(row: Snapshot): SeasonLeaderboardEntry[] {
  if (
    (row.scope !== "GROUP" && row.scope !== "GLOBAL") ||
    !SEASON_CATEGORIES.includes(row.category as SeasonCategory)
  )
    return [];
  return [{ ...row, scope: row.scope, category: row.category as SeasonCategory }];
}

export class SeasonService {
  private botJids: ReadonlySet<string> = new Set();

  constructor(private readonly repository: SeasonRepository = seasonRepository) {}

  setBotJids(jids: ReadonlySet<string>): void {
    this.botJids = jids;
  }

  async getSeasonOverview(now = new Date()): Promise<SeasonOverview> {
    const state = await this.repository.getOrCreateState(now);
    setCachedSeasonResetScope(state.currentSeasonNumber, state.lastResetAt);
    return {
      ...state,
      remainingMs:
        state.endsAt === null ? null : Math.max(0, state.endsAt.getTime() - now.getTime()),
    };
  }

  async getGlobalLeaderboard(query: GlobalLeaderboardQuery): Promise<SeasonLeaderboardEntry[]> {
    const { category, seasonNumber, now = new Date(), botJids = this.botJids } = query;
    const current = await this.repository.getOrCreateState(now);
    if (seasonNumber !== undefined && seasonNumber !== current.currentSeasonNumber) {
      const rows = await this.repository.listSnapshots(seasonNumber, { scope: "GLOBAL", category });
      return rows.flatMap(toLeaderboardEntry);
    }

    const candidates = await this.repository.getLeaderboardCandidates(now);
    const { competitors } = buildSeasonStandings(
      candidates,
      now,
      createSeasonEligibilityFilter(botJids),
    );
    return rankSeasonCategory(competitors, category, current.currentSeasonNumber).map(
      ({ entry }) => entry,
    );
  }

  getSeasonHistory(): ReturnType<SeasonRepository["listArchives"]>;
  getSeasonHistory(seasonNumber: number): Promise<SeasonHistoryEntry | null>;
  async getSeasonHistory(seasonNumber?: number) {
    if (seasonNumber === undefined) return this.repository.listArchives();
    const archive = await this.repository.findArchive(seasonNumber);
    if (!archive) return null;
    const snapshots = await this.repository.listSnapshots(seasonNumber);
    return { archive, snapshots: snapshots.flatMap(toLeaderboardEntry) };
  }

  async triggerManualReset(
    actorJid: string,
    {
      now = new Date(),
      botJids = this.botJids,
      confirm = false,
      betaRestart = false,
    }: { now?: Date; botJids?: Iterable<string>; confirm?: boolean; betaRestart?: boolean } = {},
  ) {
    if (!roleGuard.isSuperOwner(actorJid)) {
      throw new AppUserError("Hanya Super Owner yang dapat mereset Season.");
    }
    const current = await this.repository.getOrCreateState(now);
    return resetAllGroupsForNextSeason(
      normalizeUserJid(actorJid),
      {
        now,
        botJids,
        confirm,
        betaRestart,
        expectedSeasonNumber: current.currentSeasonNumber,
      },
      this.repository,
    );
  }

  async runAutoResetIfDue(now = new Date()) {
    const current = await this.repository.getOrCreateState(now);
    if (!isSeasonResetDue(current, now)) return null;
    return resetAllGroupsForNextSeason(
      AUTO_RESET_ACTOR,
      {
        now,
        botJids: this.botJids,
        expectedSeasonNumber: current.currentSeasonNumber,
        automatic: true,
      },
      this.repository,
    );
  }
}

export const seasonService = new SeasonService();
