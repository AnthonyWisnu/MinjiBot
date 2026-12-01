const suppressedRounds = new Set<string>();

export async function suppressTicTacToeRound<T>(roundId: string, action: () => Promise<T>): Promise<T> {
  suppressedRounds.add(roundId);
  try {
    return await action();
  } finally {
    suppressedRounds.delete(roundId);
  }
}

export function isTicTacToeRewardSuppressed(roundId: string): boolean {
  return suppressedRounds.has(roundId);
}

export function clearTicTacToeSuppressedRounds(): void {
  suppressedRounds.clear();
}
