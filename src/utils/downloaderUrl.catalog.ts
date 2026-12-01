import net from "node:net";

import { normalizeHostname } from "./ipGuard.helper";

export type DownloaderPlatform =
  | "tiktok"
  | "instagram"
  | "youtube"
  | "twitter"
  | "pinterest"
  | "facebook"
  | "threads"
  | "github";

export const ALLOWED_DOWNLOADER_DOMAINS: Record<DownloaderPlatform, readonly string[]> = {
  tiktok: ["tiktok.com", "vt.tiktok.com", "vm.tiktok.com", "m.tiktok.com", "t.tiktok.com", "lite.tiktok.com"],
  instagram: ["instagram.com", "instagr.am"],
  youtube: ["youtube.com", "youtu.be", "music.youtube.com"],
  twitter: ["twitter.com", "x.com", "mobile.twitter.com", "m.twitter.com", "t.co", "fxtwitter.com", "vxtwitter.com", "fixupx.com"],
  pinterest: [
    "pinterest.com", "www.pinterest.com", "pin.it", "id.pinterest.com", "pinterest.co.uk",
    "pinterest.jp", "pinterest.de", "pinterest.fr", "pinterest.ca", "pinterest.com.au",
    "pinterest.es", "pinterest.it", "pinterest.ph", "pinterest.co.kr",
  ],
  facebook: ["facebook.com", "www.facebook.com", "m.facebook.com", "web.facebook.com", "fb.watch", "fb.com"],
  threads: ["threads.net", "www.threads.net", "threads.com", "www.threads.com"],
  github: ["github.com", "www.github.com"],
};

export function parseHttpUrl(input?: string): URL | null {
  if (!input || typeof input !== "string") return null;
  try {
    const parsed = new URL(input.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (parsed.username !== "" || parsed.password !== "") return null;
    return parsed;
  } catch {
    return null;
  }
}

export function isValidHttpUrl(input?: string): boolean {
  return parseHttpUrl(input) !== null;
}

export function matchesAllowedDomain(hostnameInput: string, allowedDomains: readonly string[]): boolean {
  const host = normalizeHostname(hostnameInput);
  if (!host || net.isIP(host) !== 0) return false;

  return allowedDomains.some((rawDomain) => {
    const domain = rawDomain.toLowerCase().replace(/^\.+|\.+$/g, "");
    return domain.length > 0 && (host === domain || host.endsWith(`.${domain}`));
  });
}

export function isAllowedDomainUrl(rawUrl: string | undefined, allowedDomains: readonly string[]): URL | null {
  const parsed = parseHttpUrl(rawUrl);
  if (!parsed) return null;
  if (parsed.port !== "" && parsed.port !== "443" && parsed.port !== "80") return null;
  if (!matchesAllowedDomain(parsed.hostname, allowedDomains)) return null;

  if (parsed.protocol === "http:") parsed.protocol = "https:";
  if (parsed.port === "80" || parsed.port === "443") parsed.port = "";
  return parsed;
}

export function parseAllowedDownloaderUrl(rawUrl: string | undefined, platform: DownloaderPlatform): URL | null {
  return isAllowedDomainUrl(rawUrl, ALLOWED_DOWNLOADER_DOMAINS[platform]);
}

/**
 * Mengekstrak URL HTTP/HTTPS pertama dari teks argumen mentah (mendukung link share dengan caption).
 */
export function extractFirstHttpUrl(input?: string): string | undefined {
  if (!input || typeof input !== "string") return undefined;
  const trimmed = input.trim();
  if (!trimmed) return undefined;

  const match = /https?:\/\/[^\s<>"'`]+/i.exec(trimmed);
  if (match?.[0]) return match[0].replace(/[),.;!?]+$/, "");
  return trimmed.split(/\s+/)[0];
}
