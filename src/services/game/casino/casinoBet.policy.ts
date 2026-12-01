export const CASINO_TABLE_COOLDOWN_MS = 15_000;

export function getCasinoBetCap(level: number): bigint {
  const safeLevel = Math.max(1, Math.min(1_000, Math.floor(Number.isFinite(level) ? level : 1)));
  const cap = 100_000n + BigInt(safeLevel) * 50_000n;
  return cap < 15_000_000n ? cap : 15_000_000n;
}

export function applyEvenOddsTableFee(bet: bigint, netDelta: bigint): { delta: bigint; fee: bigint } {
  const fee = bet / 20n;
  if (netDelta > 0n) return { delta: netDelta - 2n * fee, fee };
  if (netDelta === 0n) return { delta: -fee, fee };
  return { delta: netDelta, fee };
}
