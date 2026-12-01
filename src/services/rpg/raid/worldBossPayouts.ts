interface DamageEntry {
  userJid: string;
  damage: number;
}

export function computeWorldBossPayouts(
  rankings: readonly DamageEntry[],
  pool: bigint,
  finisherJid: string,
): Map<string, bigint> {
  const totalDamage = rankings.reduce((sum, entry) => sum + entry.damage, 0);
  const contenders = rankings.filter(({ damage }) => damage > 0 && damage * 100 >= totalDamage * 3);
  if (contenders.length === 0) return new Map();
  const mvp = contenders[0]?.userJid;
  const finisherEligible = contenders.some(({ userJid }) => userJid === finisherJid);
  const mvpBonus = (pool * 15n) / 100n;
  const finisherBonus = finisherEligible ? (pool * 5n) / 100n : 0n;
  const basePool = pool - mvpBonus - finisherBonus;
  const shares = contenders.map(({ userJid, damage }) => ({
    userJid,
    weight: BigInt(Math.round(Math.sqrt(damage) * 1_000)),
  }));
  const totalWeight = shares.reduce((sum, share) => sum + share.weight, 0n);
  const perPlayerCap = (pool * (rankings.length === 1 ? 55n : 45n)) / 100n;
  return new Map(
    shares.map(({ userJid, weight }) => {
      const payout =
        (basePool * weight) / totalWeight +
        (userJid === mvp ? mvpBonus : 0n) +
        (userJid === finisherJid ? finisherBonus : 0n);
      return [userJid, payout > perPlayerCap ? perPlayerCap : payout];
    }),
  );
}
