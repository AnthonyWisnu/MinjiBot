import { PET_TIER_WEIGHT } from "../rpgCatalog";
import {
  calculateFeaturedPetPower,
  clampPetStage,
  PET_TYPES,
  type MemberRpgState,
  type PetEvolutionStage,
  type PetType,
} from "../rpgState";

export function evictOldestIfNeeded<K, V>(map: Map<K, V>, maxEntries: number): void {
  while (map.size >= maxEntries) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

export function getStrongestPet(
  state: MemberRpgState,
): { id: PetType; level: number; exp: number; stage: PetEvolutionStage } | null {
  let best: { id: PetType; level: number; exp: number; stage: PetEvolutionStage } | null = null;
  for (const petKey of PET_TYPES) {
    const p = state.pets[petKey];
    if (p.level > 0) {
      const stage = clampPetStage(p.stage);
      const curScore = calculateFeaturedPetPower(p.level, stage) + PET_TIER_WEIGHT[petKey] * 25;
      const bestScore = best
        ? calculateFeaturedPetPower(best.level, best.stage) + PET_TIER_WEIGHT[best.id] * 25
        : -1;
      if (!best || curScore > bestScore || (curScore === bestScore && p.exp > best.exp)) {
        best = { id: petKey, level: p.level, exp: p.exp, stage };
      }
    }
  }
  return best;
}
