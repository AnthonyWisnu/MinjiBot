import { lookup as dnsLookup } from "node:dns/promises";

import { BoundedTtlCache } from "../../utils/ttlCache";
import { searchAniListCharacterQuery, searchAniListMediaQuery } from "./geek/anilist.helper";
import { normalizeCharacterQuery } from "./geek/characterSearch.helper";
import type {
  AniListCharacterResult,
  AniListMediaResult,
  DogImageResult,
  FreeGameEntry,
  GeekNetTransport,
  HttpCatResult,
  IpLookupResult,
  PokemonResult,
} from "./geek/geekNetwork.types";
import {
  getHttpCatApi,
  getRandomDogApi,
  listFreeGamesApi,
  lookupIpInfoApi,
  lookupPokemonApi,
} from "./geek/pokemonAndExtras.helper";

export type {
  AniListCharacterResult,
  AniListMediaResult,
  DogImageResult,
  FreeGameEntry,
  HttpCatResult,
  IpLookupResult,
  PokemonResult,
};

const USER_AGENT =
  "MinjiBot/2.0 (https://github.com/AnthonyWisnu/MinjiBot; non-commercial WhatsApp bot)";
const FETCH_TIMEOUT_MS = 10_000;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

type FetchFn = typeof fetch;
type DnsLookupFn = (host: string) => Promise<{ address: string }>;

export class GeekNetworkService {
  private readonly gamesCache = new BoundedTtlCache<FreeGameEntry[]>(10, 15 * 60 * 1000);
  private readonly ipCache = new BoundedTtlCache<IpLookupResult>(60, 15 * 60 * 1000);
  private readonly characterCache = new BoundedTtlCache<AniListCharacterResult>(120, 12 * 60 * 60 * 1000);
  private readonly transport: GeekNetTransport;

  constructor(
    private readonly fetchFn: FetchFn = fetch,
    private readonly lookupFn: DnsLookupFn = (host) => dnsLookup(host),
  ) {
    this.transport = {
      fetchWithTimeout: (url, opts) => this.fetchWithTimeout(url, opts),
      downloadImageSafe: (url) => this.downloadImageSafe(url),
    };
  }

  private async fetchWithTimeout(
    url: string,
    options: { method?: string; headers?: Record<string, string>; body?: string } = {},
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, FETCH_TIMEOUT_MS);
    try {
      return await this.fetchFn(url, {
        method: options.method,
        body: options.body,
        headers: { "User-Agent": USER_AGENT, ...(options.headers ?? {}) },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private async downloadImageSafe(url: string | null | undefined): Promise<Buffer | null> {
    if (!url || !/^https:\/\//i.test(url)) return null;
    try {
      const res = await this.fetchWithTimeout(url);
      if (!res.ok) return null;
      const contentLen = Number.parseInt(res.headers.get("content-length") ?? "0", 10);
      if (contentLen > MAX_IMAGE_BYTES) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      return buf.byteLength > 0 && buf.byteLength <= MAX_IMAGE_BYTES ? buf : null;
    } catch {
      return null;
    }
  }

  searchAniListMedia(queryText: string, type: "ANIME" | "MANGA"): Promise<AniListMediaResult> {
    return searchAniListMediaQuery(this.transport, queryText, type);
  }

  async searchAniListCharacter(queryText: string): Promise<AniListCharacterResult> {
    const cacheKey = normalizeCharacterQuery(queryText);
    if (cacheKey.length > 0) {
      const cached = this.characterCache.get(cacheKey);
      if (cached) {
        return { ...cached };
      }
    }
    const fresh = await searchAniListCharacterQuery(this.transport, queryText);
    if (cacheKey.length > 0) {
      this.characterCache.set(cacheKey, fresh);
    }
    return fresh;
  }

  lookupPokemon(rawQuery: string): Promise<PokemonResult> {
    return lookupPokemonApi(this.transport, rawQuery);
  }

  listFreeGames(rawPlatform?: string): Promise<{ platform: string; games: FreeGameEntry[] }> {
    return listFreeGamesApi(this.transport, this.gamesCache, rawPlatform);
  }

  getRandomDog(): Promise<DogImageResult> {
    return getRandomDogApi(this.transport);
  }

  getHttpCat(rawCode: string): Promise<HttpCatResult> {
    return getHttpCatApi(this.transport, rawCode);
  }

  lookupIpInfo(rawTarget: string): Promise<IpLookupResult> {
    return lookupIpInfoApi(this.transport, this.lookupFn, this.ipCache, rawTarget);
  }
}

export const geekNetworkService = new GeekNetworkService();
