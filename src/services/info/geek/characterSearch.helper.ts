import { ANIME_CHARACTER_ALIASES } from "./characterAlias.catalog";
import { type AniListCharacterResult, type GeekNetTransport, stripHtml } from "./geekNetwork.types";

const KITSU_CHARACTER_ENDPOINT = "https://kitsu.io/api/edge/characters";

export interface RawAniListCharNode {
  id?: number;
  name?: { full?: string; native?: string | null; alternative?: (string | null)[] | null };
  gender?: string | null;
  favourites?: number;
  description?: string | null;
  siteUrl?: string;
  image?: { large?: string | null };
  media?: { nodes?: { title?: { romaji?: string } }[] };
}

export function normalizeCharacterQuery(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[-_.']/g, " ")
    .replace(/\s+/g, " ");
}

function tokenizeQuery(norm: string): string[] {
  return norm.split(" ").filter((t) => t.length >= 2);
}

export function buildCharacterQueryVariants(rawQuery: string): string[] {
  const trimmed = rawQuery.trim().replace(/\s+/g, " ");
  if (!trimmed) return [];

  const norm = normalizeCharacterQuery(trimmed);
  const variants: string[] = [];
  const push = (candidate: string | undefined) => {
    const clean = candidate?.trim();
    if (clean && !variants.some((v) => v.toLowerCase() === clean.toLowerCase())) {
      variants.push(clean);
    }
  };

  push(ANIME_CHARACTER_ALIASES[norm]);
  push(trimmed);

  const stripped = trimmed.replace(/[-_.]+/g, " ").replace(/\s+/g, " ").trim();
  push(stripped);

  const words = stripped.split(" ").filter(Boolean);
  if (words.length === 2 && words[0] && words[1]) {
    push(`${words[1]} ${words[0]}`);
  }
  return variants;
}

export function scoreAniListCandidate(
  candidate: RawAniListCharNode,
  queryVariants: readonly string[],
): number {
  const full = candidate.name?.full ?? "";
  const normFull = normalizeCharacterQuery(full);
  const alts = (candidate.name?.alternative ?? [])
    .filter((a): a is string => typeof a === "string" && a.trim().length > 0)
    .map((a) => normalizeCharacterQuery(a));

  let score = Math.min(250, Math.log10((candidate.favourites ?? 0) + 1) * 55);

  for (const variant of queryVariants) {
    const qNorm = normalizeCharacterQuery(variant);
    if (!qNorm) continue;
    if (normFull === qNorm || alts.some((a) => a === qNorm)) {
      score += 1_000;
      break;
    }
    const qTokens = tokenizeQuery(qNorm);
    const fullTokens = new Set(tokenizeQuery(normFull));
    if (qTokens.length > 0 && qTokens.every((t) => fullTokens.has(t))) {
      score += 550;
      break;
    }
    if (normFull.includes(qNorm) || alts.some((a) => a.includes(qNorm))) {
      score += 320;
    }
  }
  return score;
}

export function pickBestAniListCandidate(
  candidates: readonly RawAniListCharNode[],
  queryVariants: readonly string[],
): RawAniListCharNode | null {
  let best: RawAniListCharNode | null = null;
  let bestScore = -1;
  for (const item of candidates) {
    if (!item.name?.full) continue;
    const score = scoreAniListCandidate(item, queryVariants);
    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }
  return best;
}

export async function searchKitsuCharacterFallback(
  transport: GeekNetTransport,
  queryVariants: readonly string[],
): Promise<AniListCharacterResult | null> {
  const primary = queryVariants[0];
  if (!primary) return null;

  try {
    const url = `${KITSU_CHARACTER_ENDPOINT}?filter%5Bname%5D=${encodeURIComponent(primary)}&page%5Blimit%5D=5`;
    const res = await transport.fetchWithTimeout(url, {
      headers: { Accept: "application/vnd.api+json" },
    });
    if (!res.ok) return null;

    const json = (await res.json()) as {
      data?: {
        id?: string;
        attributes?: {
          canonicalName?: string | null;
          name?: string | null;
          otherNames?: string[] | null;
          description?: string | null;
          image?: { original?: string | null; large?: string | null } | null;
        };
      }[];
    };

    const rows = json.data ?? [];
    const normalizedQueries = queryVariants.map((v) => normalizeCharacterQuery(v));
    const scored = rows
      .map((row) => {
        const attr = row.attributes;
        const full = attr?.canonicalName ?? attr?.name ?? "";
        const normFull = normalizeCharacterQuery(full);
        let matchScore = normFull ? 10 : 0;
        for (const qNorm of normalizedQueries) {
          if (normFull === qNorm) matchScore += 1000;
          else if (normFull.includes(qNorm)) matchScore += 400;
          else {
            const qTokens = tokenizeQuery(qNorm);
            if (qTokens.length > 0 && qTokens.every((t) => normFull.includes(t))) {
              matchScore += 300;
            }
          }
        }
        return { row, full, matchScore };
      })
      .filter((entry) => entry.full.length > 0 && entry.matchScore >= 300)
      .sort((a, b) => b.matchScore - a.matchScore);

    const picked = scored[0]?.row;
    const attr = picked?.attributes;
    if (!picked || !attr) return null;

    const imageUrl = attr.image?.original ?? attr.image?.large ?? null;
    const idNum = picked.id && /^\d+$/.test(picked.id) ? Number.parseInt(picked.id, 10) : null;
    return {
      id: idNum,
      nameFull: attr.canonicalName ?? attr.name ?? primary,
      nameNative: null,
      gender: null,
      favourites: 0,
      appearances: ["Anime / Manga (Kitsu)"],
      description: stripHtml(attr.description, 380),
      siteUrl: picked.id ? `https://kitsu.io/characters/${picked.id}` : "",
      imageUrl,
      imageBuffer: await transport.downloadImageSafe(imageUrl),
    };
  } catch {
    return null;
  }
}
