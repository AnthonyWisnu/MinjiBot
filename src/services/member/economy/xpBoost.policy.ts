export function capXpBoost(baseXp: number, boostedXp: number, legacyStars = 0): number {
  if (!Number.isFinite(baseXp) || baseXp <= 0 || !Number.isFinite(boostedXp) || boostedXp <= 0) return 0;
  const bonus = 1 + Math.max(0, Math.min(5, Math.floor(legacyStars))) / 100;
  return Math.min(Math.floor(baseXp * 2), Math.max(1, Math.round(boostedXp * bonus)));
}
