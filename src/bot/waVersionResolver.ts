import {
  DEFAULT_CONNECTION_CONFIG,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  type WAVersion,
} from "@whiskeysockets/baileys";

import { logger } from "../config/logger";

export const WA_VERSION_FETCH_TIMEOUT_MS = 5000;
export const BAILEYS_MONOREPO_DEFAULTS_URL =
  "https://raw.githubusercontent.com/WhiskeySockets/Baileys/master/packages/baileys/src/Defaults/index.ts";
export const SAFE_FALLBACK_WA_VERSION: WAVersion = [2, 3000, 1057607588];

export type WaVersionSource =
  | "wa-web"
  | "baileys-github"
  | "baileys-monorepo"
  | "cache"
  | "fallback";

export interface WaVersionFetchResult {
  version: WAVersion;
  isLatest: boolean;
  error?: unknown;
}

export interface WaVersionResolution {
  version: WAVersion;
  isLatest: boolean;
  source: WaVersionSource;
}

export interface WaVersionResolverDeps {
  timeoutMs?: number;
  defaultVersion?: WAVersion;
  fetchWaWeb?: () => Promise<WaVersionFetchResult>;
  fetchBaileys?: () => Promise<WaVersionFetchResult>;
  fetchMonorepoDefaults?: () => Promise<string>;
}

let cachedLatestWaVersion: WAVersion | null = null;

/** Memvalidasi tuple versi WA [major, minor, build] berisi bilangan bulat non-negatif. */
export function isValidWaVersion(version: unknown): version is WAVersion {
  return (
    Array.isArray(version) &&
    version.length === 3 &&
    version.every((part) => typeof part === "number" && Number.isInteger(part) && part >= 0)
  );
}

/** Membandingkan dua versi WhatsApp Web secara leksikografis. */
export function compareWaVersion(a: WAVersion, b: WAVersion): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/** Mengekstrak konstanta `const version = [a, b, c]` dari source Defaults Baileys. */
export function parseDefaultsVersion(sourceText: string): WAVersion | null {
  const match = /const\s+version\s*=\s*\[\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\]/.exec(sourceText);
  if (!match) return null;

  const parsed: WAVersion = [Number(match[1]), Number(match[2]), Number(match[3])];
  return isValidWaVersion(parsed) ? parsed : null;
}

/** Mengosongkan cache versi WA di memori (khusus kebutuhan pengujian). */
export function resetCachedWaVersionForTest(): void {
  cachedLatestWaVersion = null;
}

async function runWithTimeout<T>(
  task: () => Promise<T>,
  timeoutMs: number,
  label: string,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      task(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Timeout mengambil ${label} (${String(timeoutMs)}ms)`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function fetchDefaultMonorepoSource(): Promise<string> {
  const response = await fetch(BAILEYS_MONOREPO_DEFAULTS_URL, { method: "GET" });
  if (!response.ok) {
    throw new Error(`HTTP ${String(response.status)} saat mengambil Baileys monorepo Defaults`);
  }
  return response.text();
}

async function tryResolveLiveSource(
  source: "wa-web" | "baileys-github" | "baileys-monorepo",
  fetcher: () => Promise<WaVersionFetchResult>,
  timeoutMs: number,
): Promise<WaVersionResolution | null> {
  try {
    const result = await runWithTimeout(fetcher, timeoutMs, source);
    if (result.isLatest && isValidWaVersion(result.version)) {
      cachedLatestWaVersion = [...result.version] as WAVersion;
      return {
        version: [...result.version] as WAVersion,
        isLatest: true,
        source,
      };
    }

    logger.warn(
      {
        source,
        isLatest: result.isLatest,
        err: result.error,
      },
      "Sumber versi WhatsApp tidak mengembalikan versi terbaru",
    );
  } catch (error: unknown) {
    logger.warn({ source, err: error }, "Gagal mengambil versi WhatsApp dari sumber remote");
  }

  return null;
}

/**
 * Menyelesaikan versi klien WhatsApp Web terbaru secara berlapis agar koneksi tidak
 * jatuh ke versi usang (penyebab error 405 Method Not Allowed) saat repositori upstream berubah.
 */
export async function resolveWhatsAppWebVersion(
  deps: WaVersionResolverDeps = {},
): Promise<WaVersionResolution> {
  const timeoutMs = deps.timeoutMs ?? WA_VERSION_FETCH_TIMEOUT_MS;
  const fetchWaWeb = deps.fetchWaWeb ?? (() => fetchLatestWaWebVersion({}));
  const fetchBaileys = deps.fetchBaileys ?? (() => fetchLatestBaileysVersion());
  const fetchMonorepo = deps.fetchMonorepoDefaults ?? fetchDefaultMonorepoSource;

  const liveSources: {
    source: "wa-web" | "baileys-github" | "baileys-monorepo";
    fetcher: () => Promise<WaVersionFetchResult>;
  }[] = [
    { source: "wa-web", fetcher: fetchWaWeb },
    { source: "baileys-github", fetcher: fetchBaileys },
    {
      source: "baileys-monorepo",
      fetcher: async () => {
        const text = await fetchMonorepo();
        const parsed = parseDefaultsVersion(text);
        if (!parsed) {
          throw new Error("Versi tidak ditemukan pada file Defaults Baileys monorepo");
        }
        return { version: parsed, isLatest: true };
      },
    },
  ];

  for (const entry of liveSources) {
    const resolved = await tryResolveLiveSource(entry.source, entry.fetcher, timeoutMs);
    if (resolved) return resolved;
  }

  if (cachedLatestWaVersion) {
    return {
      version: [...cachedLatestWaVersion] as WAVersion,
      isLatest: false,
      source: "cache",
    };
  }

  const candidateDefault = deps.defaultVersion ?? DEFAULT_CONNECTION_CONFIG.version;
  const fallbackVersion =
    isValidWaVersion(candidateDefault) &&
    compareWaVersion(candidateDefault, SAFE_FALLBACK_WA_VERSION) > 0
      ? candidateDefault
      : SAFE_FALLBACK_WA_VERSION;

  return {
    version: [...fallbackVersion] as WAVersion,
    isLatest: false,
    source: "fallback",
  };
}
