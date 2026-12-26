import { AppUserError } from "../../../errors/appUserError";
import type { BoundedTtlCache } from "../../../utils/ttlCache";
import { assertSafeExternalUrl, type safeFetchExternal } from "../../../utils/urlValidator";
import {
  type GithubProfileInfo,
  type NpmPackageItem,
  PUBLIC_INFO_USER_AGENT,
  type WhoisDomainInfo,
} from "./publicInfo.types";

export async function translateTextExternal(
  fetchFn: typeof safeFetchExternal,
  translateCache: BoundedTtlCache<string>,
  targetLangRaw: string,
  rawText: string,
): Promise<string> {
  const lang = targetLangRaw.trim().toLowerCase();
  const text = rawText.trim();
  if (!/^[a-z]{2,5}(?:-[a-z]{2,4})?$/.test(lang)) {
    throw new AppUserError(
      "Kode bahasa tidak valid (contoh: id, en, ja, ko, ar, fr).\nFormat: *.translate en Halo dunia*",
    );
  }
  if (!text) throw new AppUserError("Masukkan teks yang ingin diterjemahkan.");
  if (text.length > 1000) throw new AppUserError("Teks terjemahan maksimal 1000 karakter.");

  const cacheKey = `${lang}:${text}`;
  const cached = translateCache.get(cacheKey);
  if (cached) return cached;

  try {
    const resp = await fetchFn(
      `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(lang)}&dt=t&q=${encodeURIComponent(text)}`,
      {
        allowedDomains: ["translate.googleapis.com"],
        headers: { "User-Agent": PUBLIC_INFO_USER_AGENT },
        signal: AbortSignal.timeout(8_000),
      },
    );
    if (resp.ok) {
      const data = (await resp.json()) as [unknown[][]?];
      const translated = Array.isArray(data[0])
        ? data[0]
            .map((seg) => (typeof seg[0] === "string" ? seg[0] : ""))
            .join("")
            .trim()
        : "";
      if (translated) {
        translateCache.set(cacheKey, translated);
        return translated;
      }
    }
  } catch {
    // Fallback MyMemory
  }

  const mmResp = await fetchFn(
    `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=autodetect|${encodeURIComponent(lang)}`,
    {
      allowedDomains: ["api.mymemory.translated.net"],
      headers: { "User-Agent": PUBLIC_INFO_USER_AGENT },
      signal: AbortSignal.timeout(8_000),
    },
  );
  if (mmResp.ok) {
    const mmJson = (await mmResp.json()) as {
      responseStatus?: number | string;
      responseData?: { translatedText?: string };
    };
    const statusOk = mmJson.responseStatus === undefined || Number(mmJson.responseStatus) === 200;
    const out = mmJson.responseData?.translatedText?.trim();
    if (statusOk && out && !out.toUpperCase().startsWith("MYMEMORY WARNING:")) {
      translateCache.set(cacheKey, out);
      return out;
    }
  }
  throw new AppUserError("Layanan terjemahan sedang sibuk. Silakan coba lagi sebentar.");
}

export async function fetchKbbiDefinition(
  fetchFn: typeof safeFetchExternal,
  kbbiCache: BoundedTtlCache<string>,
  rawWord: string,
): Promise<string> {
  const word = rawWord.trim().toLowerCase();
  if (!word || word.length > 40 || !/^[a-z0-9\s-]+$/i.test(word)) {
    throw new AppUserError("Masukkan 1 kata Bahasa Indonesia yang valid. Contoh: *.kbbi merdeka*");
  }
  const cached = kbbiCache.get(word);
  if (cached) return cached;

  const resp = await fetchFn(
    `https://id.wiktionary.org/w/api.php?action=query&prop=extracts&explaintext=1&titles=${encodeURIComponent(word)}&format=json`,
    {
      allowedDomains: ["id.wiktionary.org"],
      headers: { Accept: "application/json", "User-Agent": PUBLIC_INFO_USER_AGENT },
      signal: AbortSignal.timeout(8_000),
    },
  );
  if (!resp.ok) throw new AppUserError("Layanan kamus Bahasa Indonesia sedang sibuk. Coba lagi sebentar ya.");

  const json = (await resp.json()) as {
    query?: { pages?: Record<string, { missing?: string; extract?: string }> };
  };
  const pages = json.query?.pages ? Object.values(json.query.pages) : [];
  const extract = pages[0]?.extract?.trim();
  if (!extract || pages[0]?.missing !== undefined) {
    throw new AppUserError(`Kata *${word}* tidak ditemukan di kamus Bahasa Indonesia.`);
  }
  const cleaned = extract
    .replace(/^={2,}\s*(.+?)\s*={2,}$/gm, "*$1*")
    .replace(/\n{3,}/g, "\n\n")
    .slice(0, 1000)
    .trim();
  kbbiCache.set(word, cleaned);
  return cleaned;
}

export async function fetchGithubProfile(
  fetchFn: typeof safeFetchExternal,
  githubCache: BoundedTtlCache<GithubProfileInfo>,
  rawUsername: string,
): Promise<GithubProfileInfo> {
  const username = rawUsername.trim().replace(/^@/, "");
  if (!/^[a-zA-Z0-9-]{1,39}$/.test(username)) {
    throw new AppUserError("Username GitHub tidak valid. Contoh: *.githubstalk torvalds*");
  }
  const key = username.toLowerCase();
  const cached = githubCache.get(key);
  if (cached) return cached;

  const resp = await fetchFn(`https://api.github.com/users/${encodeURIComponent(username)}`, {
    allowedDomains: ["api.github.com"],
    headers: { Accept: "application/vnd.github+json", "User-Agent": PUBLIC_INFO_USER_AGENT },
    signal: AbortSignal.timeout(8_000),
  });
  if (resp.status === 404) throw new AppUserError(`Akun GitHub *@${username}* tidak ditemukan.`);
  if (!resp.ok) throw new AppUserError("Gagal mengambil profil GitHub. Coba lagi sebentar ya.");

  const d = (await resp.json()) as {
    login: string;
    name?: string | null;
    bio?: string | null;
    public_repos?: number;
    followers?: number;
    following?: number;
    location?: string | null;
    company?: string | null;
    created_at?: string;
    html_url?: string;
    avatar_url?: string | null;
  };
  const info: GithubProfileInfo = {
    login: d.login,
    name: d.name ?? d.login,
    bio: d.bio ?? "-",
    publicRepos: d.public_repos ?? 0,
    followers: d.followers ?? 0,
    following: d.following ?? 0,
    location: d.location ?? "-",
    company: d.company ?? "-",
    createdAt: d.created_at ? d.created_at.slice(0, 10) : "-",
    htmlUrl: d.html_url ?? `https://github.com/${d.login}`,
    avatarUrl: d.avatar_url ?? null,
  };
  githubCache.set(key, info);
  return info;
}

export async function searchNpmPackagesRegistry(
  fetchFn: typeof safeFetchExternal,
  npmCache: BoundedTtlCache<NpmPackageItem[]>,
  rawQuery: string,
): Promise<NpmPackageItem[]> {
  const query = rawQuery.trim();
  if (query.length < 2 || query.length > 60)
    throw new AppUserError("Masukkan nama paket NPM. Contoh: *.npmsearch sharp*");
  const key = query.toLowerCase();
  const cached = npmCache.get(key);
  if (cached) return cached;

  const resp = await fetchFn(
    `https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(query)}&size=5`,
    {
      allowedDomains: ["registry.npmjs.org"],
      headers: { Accept: "application/json", "User-Agent": PUBLIC_INFO_USER_AGENT },
      signal: AbortSignal.timeout(8_000),
    },
  );
  if (!resp.ok) throw new AppUserError("Gagal mencari paket NPM saat ini. Coba lagi sebentar.");

  const json = (await resp.json()) as {
    objects?: {
      package?: {
        name?: string;
        version?: string;
        description?: string;
        publisher?: { username?: string };
        links?: { npm?: string };
      };
    }[];
  };
  const items: NpmPackageItem[] = (json.objects ?? [])
    .map((obj) => obj.package)
    .filter((pkg): pkg is NonNullable<typeof pkg> => Boolean(pkg?.name))
    .map((pkg) => ({
      name: pkg.name ?? "-",
      version: pkg.version ?? "-",
      description: (pkg.description ?? "-").slice(0, 110),
      author: pkg.publisher?.username ?? "-",
      npmUrl: pkg.links?.npm ?? `https://www.npmjs.com/package/${pkg.name ?? ""}`,
    }));
  if (items.length === 0) throw new AppUserError(`Paket NPM untuk *${query}* tidak ditemukan.`);
  npmCache.set(key, items);
  return items;
}

export async function fetchWhoisDomain(
  fetchFn: typeof safeFetchExternal,
  whoisCache: BoundedTtlCache<WhoisDomainInfo>,
  rawDomain: string,
): Promise<WhoisDomainInfo> {
  const domain = rawDomain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/^www\./, "");
  if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(domain) || domain.length > 100) {
    throw new AppUserError(
      "Domain tidak valid. Contoh: *.whois google.com* atau *.whois kompas.com*",
    );
  }
  const cached = whoisCache.get(domain);
  if (cached) return cached;

  const resp = await fetchFn(`https://rdap.org/domain/${encodeURIComponent(domain)}`, {
    allowedDomains: ["rdap.org"],
    maxRedirects: 4,
    headers: {
      Accept: "application/rdap+json, application/json",
      "User-Agent": PUBLIC_INFO_USER_AGENT,
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (resp.status === 404)
    throw new AppUserError(`Domain *${domain}* tidak terdaftar atau informasinya tidak tersedia.`);
  if (!resp.ok) throw new AppUserError("Gagal mengambil info WHOIS untuk domain tersebut.");

  const json = (await resp.json()) as {
    ldhName?: string;
    status?: string[];
    events?: { eventAction?: string; eventDate?: string }[];
    nameservers?: { ldhName?: string }[];
    entities?: { roles?: string[]; vcardArray?: [string, [string, unknown, string, unknown][]] }[];
  };
  const fnRow = json.entities
    ?.find((e) => e.roles?.includes("registrar"))
    ?.vcardArray?.[1]?.find((row) => row[0] === "fn");
  const findEvent = (action: string): string =>
    json.events
      ?.find((e) => e.eventAction?.toLowerCase().includes(action))
      ?.eventDate?.slice(0, 10) ?? "-";

  const info: WhoisDomainInfo = {
    domain: json.ldhName ?? domain,
    registrar: fnRow && typeof fnRow[3] === "string" ? fnRow[3] : "-",
    statuses: (json.status ?? []).slice(0, 4),
    createdAt: findEvent("registration"),
    updatedAt: findEvent("last changed"),
    expiresAt: findEvent("expiration"),
    nameservers: (json.nameservers ?? [])
      .map((ns) => ns.ldhName ?? "")
      .filter(Boolean)
      .slice(0, 4),
  };
  whoisCache.set(domain, info);
  return info;
}

export async function shortenExternalUrl(
  fetchFn: typeof safeFetchExternal,
  rawUrl: string,
): Promise<string> {
  const targetUrl = (
    await assertSafeExternalUrl(rawUrl.trim(), { requireHttps: false })
  ).toString();
  try {
    const resp = await fetchFn(
      `https://tinyurl.com/api-create.php?url=${encodeURIComponent(targetUrl)}`,
      {
        allowedDomains: ["tinyurl.com"],
        headers: { "User-Agent": PUBLIC_INFO_USER_AGENT },
        signal: AbortSignal.timeout(8_000),
      },
    );
    if (resp.ok) {
      const short = (await resp.text()).trim();
      if (short.startsWith("https://") || short.startsWith("http://")) return short;
    }
  } catch {
    // Fallback is.gd
  }
  const fallback = await fetchFn(
    `https://is.gd/create.php?format=simple&url=${encodeURIComponent(targetUrl)}`,
    {
      allowedDomains: ["is.gd"],
      headers: { "User-Agent": PUBLIC_INFO_USER_AGENT },
      signal: AbortSignal.timeout(8_000),
    },
  );
  if (fallback.ok) {
    const short = (await fallback.text()).trim();
    if (short.startsWith("https://") || short.startsWith("http://")) return short;
  }
  throw new AppUserError("Gagal memperpendek tautan. Coba lagi beberapa saat lagi.");
}
