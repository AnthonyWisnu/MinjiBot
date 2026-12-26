import dns from "node:dns";
import net from "node:net";

import { AppUserError } from "../errors/appUserError";
import {
  ALLOWED_DOWNLOADER_DOMAINS,
  type DownloaderPlatform,
  extractFirstHttpUrl,
  isAllowedDomainUrl,
  isValidHttpUrl,
  matchesAllowedDomain,
  parseAllowedDownloaderUrl,
  parseHttpUrl,
} from "./downloaderUrl.catalog";
import { isPrivateOrReservedIp, normalizeHostname } from "./ipGuard.helper";

export {
  ALLOWED_DOWNLOADER_DOMAINS,
  type DownloaderPlatform,
  extractFirstHttpUrl,
  isAllowedDomainUrl,
  isPrivateOrReservedIp,
  isValidHttpUrl,
  matchesAllowedDomain,
  parseAllowedDownloaderUrl,
  parseHttpUrl,
};

export interface DnsAddressRecord {
  address: string;
  family: number;
}

export type DnsLookupAllFn = (hostname: string) => Promise<readonly DnsAddressRecord[]>;

const defaultDnsLookupAll: DnsLookupAllFn = (hostname: string) =>
  dns.promises.lookup(hostname, { all: true, order: "verbatim" });

export interface SafeExternalUrlOptions {
  allowedDomains?: readonly string[];
  requireHttps?: boolean;
  dnsLookup?: DnsLookupAllFn;
}

export async function assertSafeExternalUrl(
  rawUrl: string,
  options?: readonly string[] | SafeExternalUrlOptions,
): Promise<URL> {
  const resolvedOptions: SafeExternalUrlOptions = Array.isArray(options)
    ? { allowedDomains: options }
    : ((options as SafeExternalUrlOptions | undefined) ?? {});

  const requireHttps = resolvedOptions.requireHttps ?? true;
  const dnsLookup = resolvedOptions.dnsLookup ?? defaultDnsLookupAll;
  const allowedDomains = resolvedOptions.allowedDomains;

  let parsed: URL | null;
  if (allowedDomains && allowedDomains.length > 0) {
    parsed = isAllowedDomainUrl(rawUrl, allowedDomains);
    if (!parsed) throw new AppUserError("Link tidak valid atau domain tidak diizinkan.");
  } else {
    parsed = parseHttpUrl(rawUrl);
    if (!parsed) throw new AppUserError("Link tidak valid.");
    if (requireHttps && parsed.protocol !== "https:") throw new AppUserError("Link eksternal wajib menggunakan HTTPS.");
    if (parsed.port !== "" && parsed.port !== "443" && (requireHttps || parsed.port !== "80")) {
      throw new AppUserError("Port link eksternal tidak diizinkan.");
    }
  }

  const host = normalizeHostname(parsed.hostname);
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new AppUserError("Alamat tujuan tidak diizinkan.");
  }

  if (net.isIP(host) !== 0) {
    if (isPrivateOrReservedIp(host)) throw new AppUserError("Alamat IP privat atau lokal tidak diizinkan.");
    return parsed;
  }

  let records: readonly DnsAddressRecord[];
  try {
    records = await dnsLookup(host);
  } catch {
    throw new AppUserError("Domain link tidak dapat diakses.");
  }
  if (records.length === 0) throw new AppUserError("Domain link tidak ditemukan.");
  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new AppUserError("Alamat tujuan mengarah ke jaringan internal yang diblokir.");
    }
  }
  return parsed;
}

export interface SafeFetchOptions extends RequestInit {
  maxRedirects?: number;
  allowedDomains?: readonly string[];
  dnsLookup?: DnsLookupAllFn;
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export async function safeFetchExternal(rawUrl: string, options: SafeFetchOptions = {}): Promise<Response> {
  const { maxRedirects = 3, allowedDomains, dnsLookup, ...fetchInit } = options;

  let currentUrl = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const validatedUrl = await assertSafeExternalUrl(currentUrl, {
      allowedDomains: hop === 0 ? allowedDomains : undefined,
      requireHttps: true,
      dnsLookup,
    });
    const response = await fetch(validatedUrl.toString(), { ...fetchInit, redirect: "manual" });
    if (!REDIRECT_STATUSES.has(response.status)) return response;
    if (hop === maxRedirects) throw new AppUserError("Tautan terlalu banyak dialihkan sehingga media tidak dapat diambil.");

    const location = response.headers.get("location");
    if (!location) return response;
    currentUrl = new URL(location, validatedUrl).toString();
  }
  throw new AppUserError("Gagal membuka tautan tujuan. Pastikan tautan masih aktif.");
}

const REDIRECT_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

export async function resolveRedirectUrl(
  rawUrl: string,
  options: { maxRedirects?: number; allowedDomains?: readonly string[]; dnsLookup?: DnsLookupAllFn } = {},
): Promise<string> {
  const { maxRedirects = 4, allowedDomains, dnsLookup } = options;
  let currentUrl = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const validatedUrl = await assertSafeExternalUrl(currentUrl, {
      allowedDomains: hop === 0 ? allowedDomains : undefined,
      requireHttps: true,
      dnsLookup,
    });

    let response: Response;
    try {
      response = await fetch(validatedUrl.toString(), {
        method: "HEAD",
        redirect: "manual",
        headers: { "User-Agent": REDIRECT_USER_AGENT },
        signal: AbortSignal.timeout(10_000),
      });
      if (response.status === 405 || response.status === 403 || response.status === 400) {
        await response.body?.cancel();
        response = await fetch(validatedUrl.toString(), {
          method: "GET",
          redirect: "manual",
          headers: { "User-Agent": REDIRECT_USER_AGENT },
          signal: AbortSignal.timeout(10_000),
        });
      }
    } catch {
      return currentUrl;
    }

    if (!REDIRECT_STATUSES.has(response.status)) {
      await response.body?.cancel();
      return currentUrl;
    }
    const location = response.headers.get("location");
    await response.body?.cancel();
    if (!location) return currentUrl;
    currentUrl = new URL(location, validatedUrl).toString();
  }
  return currentUrl;
}
