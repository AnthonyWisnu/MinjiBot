import type { NpcCharacterKind } from "../rpg/rpgState";
import { renderNpcFallbackAvatarImage } from "./npc/npcAvatarRenderer.helper";
import {
  CURATED_GAME_NPCS_PART1,
  type CuratedNpcCharacter,
} from "./npc/npcCuratedPart1.catalog";
import { CURATED_GAME_NPCS_PART2 } from "./npc/npcCuratedPart2.catalog";

export type { CuratedNpcCharacter };

export const CURATED_GAME_CHARACTERS: readonly CuratedNpcCharacter[] = [
  ...CURATED_GAME_NPCS_PART1,
  ...CURATED_GAME_NPCS_PART2,
];

export function findCuratedGameCharacter(rawQuery: string): CuratedNpcCharacter | null {
  const q = rawQuery.trim().toLowerCase().replace(/\s+/g, " ");
  if (!q) return null;

  for (const c of CURATED_GAME_CHARACTERS) {
    if (c.name.toLowerCase() === q || c.aliases.includes(q)) {
      return c;
    }
  }
  if (q.length >= 4) {
    for (const c of CURATED_GAME_CHARACTERS) {
      if (
        c.name.toLowerCase().includes(q) ||
        c.aliases.some((a) => a.length >= 4 && a.includes(q))
      ) {
        return c;
      }
    }
  }
  return null;
}

export function renderNpcFallbackAvatar(input: {
  name: string;
  sourceTitle: string;
  kind: NpcCharacterKind;
  accentColor?: string;
}): Promise<Buffer> {
  return renderNpcFallbackAvatarImage(input);
}
