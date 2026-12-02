import type { NpcCharacterKind } from "../rpg/rpgState";
import { renderNpcFallbackAvatarImage } from "./npc/npcAvatarRenderer.helper";
import {
  CURATED_GAME_NPCS_PART1,
  type CuratedNpcCharacter,
} from "./npc/npcCuratedPart1.catalog";
import { CURATED_GAME_NPCS_PART2 } from "./npc/npcCuratedPart2.catalog";
import { CURATED_GAME_NPCS_PART3 } from "./npc/npcCuratedPart3.catalog";
import { CURATED_GAME_NPCS_PART4 } from "./npc/npcCuratedPart4.catalog";

export type { CuratedNpcCharacter };

export const CURATED_GAME_CHARACTERS: readonly CuratedNpcCharacter[] = [
  ...CURATED_GAME_NPCS_PART1,
  ...CURATED_GAME_NPCS_PART2,
  ...CURATED_GAME_NPCS_PART3,
  ...CURATED_GAME_NPCS_PART4,
];

const ANIME_DISAMBIGUATION_TERMS = [
  "anime",
  "manga",
  "one piece",
  "nico robin",
  "gintama",
  "naruto",
  "bleach",
  "jujutsu",
  "kimetsu",
  "frieren",
  "solo leveling",
];

function normalizeNpcLookupText(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[-_.']/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function compactNpcLookupText(norm: string): string {
  return norm.replace(/\s+/g, "");
}

function hasExplicitAnimeIntent(normQuery: string): boolean {
  return ANIME_DISAMBIGUATION_TERMS.some((term) => normQuery.includes(term));
}

export function findCuratedGameCharacter(rawQuery: string): CuratedNpcCharacter | null {
  const q = normalizeNpcLookupText(rawQuery);
  if (!q || hasExplicitAnimeIntent(q)) return null;

  const compactQ = compactNpcLookupText(q);
  const qTokens = q.split(" ").filter((t) => t.length >= 2);

  // Tier 1: Exact normalized match (termasuk bentuk tanpa spasi seperti "hutao", "raiden")
  for (const c of CURATED_GAME_CHARACTERS) {
    const cName = normalizeNpcLookupText(c.name);
    if (cName === q || compactNpcLookupText(cName) === compactQ) {
      return c;
    }
    for (const alias of c.aliases) {
      const nAlias = normalizeNpcLookupText(alias);
      if (nAlias === q || compactNpcLookupText(nAlias) === compactQ) {
        return c;
      }
    }
  }

  // Tier 2: Urutan kata bebas (token subset), misal "shogun raiden" -> "Raiden Shogun"
  if (qTokens.length >= 2) {
    for (const c of CURATED_GAME_CHARACTERS) {
      const targetTexts = [c.name, ...c.aliases].map((s) => normalizeNpcLookupText(s));
      const matched = targetTexts.some((txt) => {
        const tTokens = txt.split(" ").filter(Boolean);
        return qTokens.every((qt) => tTokens.some((tt) => tt === qt || (qt.length >= 4 && tt.startsWith(qt))));
      });
      if (matched) return c;
    }
  }

  // Tier 3: Substring match untuk query >= 4 huruf
  if (q.length >= 4) {
    for (const c of CURATED_GAME_CHARACTERS) {
      const cName = normalizeNpcLookupText(c.name);
      if (
        cName.includes(q) ||
        c.aliases.some((a) => {
          const nAlias = normalizeNpcLookupText(a);
          return nAlias.length >= 4 && nAlias.includes(q);
        })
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
