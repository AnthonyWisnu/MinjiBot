import { BoundedTtlCache } from "../../utils/ttlCache";
import { safeFetchExternal } from "../../utils/urlValidator";
import {
  fetchGithubProfile,
  fetchKbbiDefinition,
  fetchWhoisDomain,
  searchNpmPackagesRegistry,
  shortenExternalUrl,
  translateTextExternal,
} from "./public/langAndDev.helper";
import {
  type CityDistanceInfo,
  type CuacaInfo,
  type GempaInfo,
  type GithubProfileInfo,
  type NpmPackageItem,
  type WhoisDomainInfo,
  type WikipediaSummaryInfo,
  describeWmoCode,
  haversineKm,
} from "./public/publicInfo.types";
import {
  computeCityDistance,
  fetchBmkgGempaList,
  fetchInfoCuaca,
  fetchInfoGempa,
  fetchWikipediaSummary,
  type GempaListMode,
} from "./public/weatherAndGeo.helper";

export {
  type CityDistanceInfo,
  type CuacaInfo,
  describeWmoCode,
  type GempaInfo,
  type GempaListMode,
  type GithubProfileInfo,
  haversineKm,
  type NpmPackageItem,
  type WhoisDomainInfo,
  type WikipediaSummaryInfo,
};

export class PublicInfoService {
  private readonly gempaCache = new BoundedTtlCache<GempaInfo>(4, 5 * 60 * 1000);
  private readonly gempaListCache = new BoundedTtlCache<GempaInfo[]>(4, 5 * 60 * 1000);
  private readonly cuacaCache = new BoundedTtlCache<CuacaInfo>(100, 15 * 60 * 1000);
  private readonly wikiCache = new BoundedTtlCache<WikipediaSummaryInfo>(100, 30 * 60 * 1000);
  private readonly kbbiCache = new BoundedTtlCache<string>(100, 30 * 60 * 1000);
  private readonly translateCache = new BoundedTtlCache<string>(150, 15 * 60 * 1000);
  private readonly githubCache = new BoundedTtlCache<GithubProfileInfo>(80, 15 * 60 * 1000);
  private readonly npmCache = new BoundedTtlCache<NpmPackageItem[]>(80, 15 * 60 * 1000);
  private readonly whoisCache = new BoundedTtlCache<WhoisDomainInfo>(80, 30 * 60 * 1000);

  constructor(private readonly fetchFn: typeof safeFetchExternal = safeFetchExternal) {}

  getInfoGempa(): Promise<GempaInfo> {
    return fetchInfoGempa(this.fetchFn, this.gempaCache);
  }

  getInfoGempaList(mode: GempaListMode): Promise<GempaInfo[]> {
    return fetchBmkgGempaList(this.fetchFn, this.gempaListCache, mode);
  }

  getInfoCuaca(rawCity: string): Promise<CuacaInfo> {
    return fetchInfoCuaca(this.fetchFn, this.cuacaCache, rawCity);
  }

  calculateCityDistance(rawCity1: string, rawCity2: string): Promise<CityDistanceInfo> {
    return computeCityDistance(this.fetchFn, rawCity1, rawCity2);
  }

  getWikipediaSummary(rawQuery: string): Promise<WikipediaSummaryInfo> {
    return fetchWikipediaSummary(this.fetchFn, this.wikiCache, rawQuery);
  }

  translateText(targetLangRaw: string, rawText: string): Promise<string> {
    return translateTextExternal(this.fetchFn, this.translateCache, targetLangRaw, rawText);
  }

  getKbbiDefinition(rawWord: string): Promise<string> {
    return fetchKbbiDefinition(this.fetchFn, this.kbbiCache, rawWord);
  }

  getGithubProfile(rawUsername: string): Promise<GithubProfileInfo> {
    return fetchGithubProfile(this.fetchFn, this.githubCache, rawUsername);
  }

  searchNpmPackages(rawQuery: string): Promise<NpmPackageItem[]> {
    return searchNpmPackagesRegistry(this.fetchFn, this.npmCache, rawQuery);
  }

  getWhoisDomain(rawDomain: string): Promise<WhoisDomainInfo> {
    return fetchWhoisDomain(this.fetchFn, this.whoisCache, rawDomain);
  }

  shortenUrl(rawUrl: string): Promise<string> {
    return shortenExternalUrl(this.fetchFn, rawUrl);
  }
}

export const publicInfoService = new PublicInfoService();
