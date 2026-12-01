import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { computeSkillIntXpMult } from "../rpgState";

export function evictOldestIfNeeded<K, V>(map: Map<K, V>, maxEntries: number): K[] {
  const evicted: K[] = [];
  while (map.size > maxEntries) {
    const firstKey = map.keys().next().value;
    if (firstKey === undefined) break;
    map.delete(firstKey);
    evicted.push(firstKey);
  }
  return evicted;
}

export function buildDamageRankings(
  damageByUser: Map<string, number>,
): { userJid: string; damage: number; sharePercent: number }[] {
  let total = 0;
  for (const dmg of damageByUser.values()) {
    total += dmg;
  }
  const entries = Array.from(damageByUser.entries())
    .filter(([, dmg]) => dmg > 0)
    .sort((a, b) => b[1] - a[1]);

  return entries.map(([userJid, damage]) => ({
    userJid,
    damage,
    sharePercent: total > 0 ? Math.round((damage / total) * 1000) / 10 : 0,
  }));
}

export function applyXpMultipliers(
  baseXp: number,
  intStat: number,
  hasXpBuff: boolean,
  groupJid?: string,
  nowMs: number = Date.now(),
  legacyStars = 0,
): number {
  const intMult = computeSkillIntXpMult(intStat);
  const buffMult = hasXpBuff ? 1.5 : 1;
  const legacyMult = 1 + Math.max(0, Math.min(5, legacyStars)) / 100;
  const computed = Math.max(1, Math.round(baseXp * intMult * buffMult * legacyMult));
  const boosted = groupJid ? applyGroupXpEvent(groupJid, computed, nowMs) : computed;
  return Math.min(Math.max(0, baseXp * 2), boosted);
}
