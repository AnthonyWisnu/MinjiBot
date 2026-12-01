interface SeasonStateLookupTx {
  seasonState?: {
    findUnique?: (args: {
      where: { id: string };
      select?: { currentSeasonNumber?: boolean; lastResetAt?: boolean };
    }) => Promise<{ currentSeasonNumber?: number; lastResetAt?: Date | null } | null>;
  };
}

let cachedSeasonScope = "s0r0";

export function formatSeasonResetScope(
  seasonNumber: number,
  lastResetAt: Date | null | undefined,
): string {
  const safeSeason = Math.max(0, Math.floor(seasonNumber));
  const resetEpoch = lastResetAt ? lastResetAt.getTime() : 0;
  return `s${String(safeSeason)}r${String(resetEpoch)}`;
}

export function setCachedSeasonResetScope(
  seasonNumber: number,
  lastResetAt: Date | null | undefined,
): string {
  cachedSeasonScope = formatSeasonResetScope(seasonNumber, lastResetAt);
  return cachedSeasonScope;
}

export function getCachedSeasonResetScope(): string {
  return cachedSeasonScope;
}

export function resetCachedSeasonResetScopeForTests(): void {
  cachedSeasonScope = "s0r0";
}

export async function resolveSeasonResetScopeInTx(tx?: unknown): Promise<string> {
  const candidate = tx as SeasonStateLookupTx | undefined;
  if (typeof candidate?.seasonState?.findUnique === "function") {
    try {
      const state = await candidate.seasonState.findUnique({
        where: { id: "global" },
        select: { currentSeasonNumber: true, lastResetAt: true },
      });
      if (state) {
        return setCachedSeasonResetScope(state.currentSeasonNumber ?? 0, state.lastResetAt);
      }
    } catch {
      // Fallback aman ke cache in-memory jika mock tx tidak menyediakan SeasonState
    }
  }
  return cachedSeasonScope;
}
