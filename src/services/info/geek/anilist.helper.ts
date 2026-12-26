import { AppUserError } from "../../../errors/appUserError";
import {
  buildCharacterQueryVariants,
  pickBestAniListCandidate,
  type RawAniListCharNode,
  searchKitsuCharacterFallback,
} from "./characterSearch.helper";
import {
  type AniListCharacterResult,
  type AniListMediaResult,
  type GeekNetTransport,
  stripHtml,
} from "./geekNetwork.types";

const ANILIST_ENDPOINT = "https://graphql.anilist.co";

export async function searchAniListMediaQuery(
  transport: GeekNetTransport,
  queryText: string,
  type: "ANIME" | "MANGA",
): Promise<AniListMediaResult> {
  const typeLabel = type === "ANIME" ? "Anime" : "Manga";
  const search = queryText.trim();
  if (!search) throw new AppUserError(`Masukkan judul ${typeLabel.toLowerCase()} yang ingin dicari.`);

  const gql = `
    query ($search: String, $type: MediaType) {
      Media(search: $search, type: $type, isAdult: false) {
        title { romaji english }
        status
        format
        episodes
        chapters
        volumes
        averageScore
        genres
        description(asHtml: false)
        siteUrl
        coverImage { large }
      }
    }
  `;

  try {
    const res = await transport.fetchWithTimeout(ANILIST_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ query: gql, variables: { search, type } }),
    });
    if (res.status === 404) throw new AppUserError(`${typeLabel} "${search}" tidak ditemukan.`);
    if (!res.ok) throw new AppUserError(`Gagal mencari data ${typeLabel.toLowerCase()} saat ini.`);

    const json = (await res.json()) as {
      data?: {
        Media?: {
          title?: { romaji?: string; english?: string | null };
          status?: string; format?: string; episodes?: number | null;
          chapters?: number | null; volumes?: number | null; averageScore?: number | null;
          genres?: string[]; description?: string | null; siteUrl?: string;
          coverImage?: { large?: string | null };
        } | null;
      };
    };

    const media = json.data?.Media;
    if (!media) throw new AppUserError(`${typeLabel} "${search}" tidak ditemukan.`);

    const episodesOrChapters =
      type === "ANIME"
        ? `${media.episodes ? String(media.episodes) : "?"} Episode`
        : `${media.chapters ? String(media.chapters) : "?"} Ch / ${media.volumes ? String(media.volumes) : "?"} Vol`;

    return {
      type,
      titleRomaji: media.title?.romaji ?? search,
      titleEnglish: media.title?.english ?? null,
      status: media.status ?? "-",
      format: media.format ?? type,
      episodesOrChapters,
      score: media.averageScore ? `${String(media.averageScore)}/100` : "-",
      genres: (media.genres ?? []).slice(0, 5),
      description: stripHtml(media.description, 420),
      siteUrl: media.siteUrl ?? "",
      imageBuffer: await transport.downloadImageSafe(media.coverImage?.large),
    };
  } catch (error: unknown) {
    if (error instanceof AppUserError) throw error;
    throw new AppUserError("Layanan pencarian anime dan manga sedang sibuk. Coba lagi sebentar ya.");
  }
}

export async function searchAniListCharacterQuery(
  transport: GeekNetTransport,
  queryText: string,
): Promise<AniListCharacterResult> {
  const search = queryText.trim();
  if (!search) throw new AppUserError("Masukkan nama karakter anime/manga. Contoh: .karakter Frieren");

  const variants = buildCharacterQueryVariants(search);
  const gql = `
    query ($search: String) {
      Page(perPage: 8) {
        characters(search: $search, sort: [SEARCH_MATCH, FAVOURITES_DESC]) {
          id
          name { full native alternative }
          gender
          favourites
          description(asHtml: false)
          siteUrl
          image { large }
          media(perPage: 3, sort: POPULARITY_DESC) {
            nodes { title { romaji } }
          }
        }
      }
    }
  `;

  let upstreamBusy = false;

  for (const variant of variants) {
    try {
      const res = await transport.fetchWithTimeout(ANILIST_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ query: gql, variables: { search: variant } }),
      });
      if (res.status === 404) continue;
      if (res.status === 429 || res.status >= 500) {
        upstreamBusy = true;
        break;
      }
      if (!res.ok) {
        upstreamBusy = true;
        break;
      }

      const json = (await res.json()) as {
        data?: {
          Page?: { characters?: RawAniListCharNode[] | null } | null;
          Character?: RawAniListCharNode | null;
        };
      };

      const pageList = json.data?.Page?.characters ?? [];
      const candidates = [
        ...pageList,
        ...(json.data?.Character ? [json.data.Character] : []),
      ];
      const char = pickBestAniListCandidate(candidates, variants);
      if (!char) continue;

      const imageUrl = typeof char.image?.large === "string" && char.image.large.length > 0 ? char.image.large : null;
      return {
        id: typeof char.id === "number" && Number.isInteger(char.id) ? char.id : null,
        nameFull: char.name?.full ?? variant,
        nameNative: char.name?.native ?? null,
        gender: typeof char.gender === "string" && char.gender.trim().length > 0 ? char.gender.trim() : null,
        favourites: char.favourites ?? 0,
        appearances: (char.media?.nodes ?? []).map((n) => n.title?.romaji ?? "").filter((s) => s.length > 0),
        description: stripHtml(char.description, 380),
        siteUrl: char.siteUrl ?? "",
        imageUrl,
        imageBuffer: await transport.downloadImageSafe(imageUrl),
      };
    } catch (error: unknown) {
      if (error instanceof AppUserError) throw error;
      upstreamBusy = true;
      break;
    }
  }

  const kitsuFallback = await searchKitsuCharacterFallback(transport, variants);
  if (kitsuFallback) {
    return kitsuFallback;
  }

  if (upstreamBusy) {
    throw new AppUserError("Layanan pencarian karakter sedang sibuk. Coba lagi sebentar ya.");
  }
  throw new AppUserError(
    `Karakter "${search}" tidak ditemukan. Coba ketik nama lebih lengkap (mis. "Sung Jinwoo", "Frieren", atau cek katalog game di *.kataloggame*).`,
  );
}
