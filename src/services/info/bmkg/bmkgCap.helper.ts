import type { WASocket } from "@whiskeysockets/baileys";

import { logger } from "../../../config/logger";
import type { safeFetchExternal } from "../../../utils/urlValidator";
import { PUBLIC_INFO_USER_AGENT } from "../public/publicInfo.types";
import {
  ALL_BMKG_PROVINCES,
  DEFAULT_BMKG_JAVA_PROVINCES,
  matchesAnyBmkgProvince,
  parseProvinceCommandInput,
} from "./bmkg.constants";
import type { BmkgWeatherAlert } from "./bmkgFeed.helper";

const MAX_CAP_IMAGE_BYTES = 8 * 1024 * 1024;

export interface BmkgCapDetail {
  severity: string | null;
  expiresAtMs: number | null;
  expiresTextWib: string | null;
  infographicUrl: string | null;
  infographicBuffer: Buffer | null;
  isExpired: boolean;
}

function extractTag(xml: string, tag: string): string {
  const regex = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i");
  const match = regex.exec(xml);
  return match?.[1]?.replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/i, "$1").trim() ?? "";
}

function translateSeverityId(raw: string): string | null {
  const lower = raw.trim().toLowerCase();
  if (!lower) return null;
  if (lower === "extreme") return "Ekstrem";
  if (lower === "severe") return "Tinggi (Waspada)";
  if (lower === "moderate") return "Sedang";
  if (lower === "minor") return "Ringan";
  return raw.trim();
}

export function formatCapTimestampWib(timestampMs: number): string {
  const formatted = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(timestampMs));
  return `${formatted.replace(".", ":")} WIB`;
}

export function parseBmkgCapXml(
  xml: string,
  nowMs = Date.now(),
): Omit<BmkgCapDetail, "infographicBuffer"> {
  const severity = translateSeverityId(extractTag(xml, "severity"));
  const expiresRaw = extractTag(xml, "expires");
  const parsedExpires = expiresRaw ? Date.parse(expiresRaw) : Number.NaN;
  const expiresAtMs = Number.isFinite(parsedExpires) ? parsedExpires : null;
  const expiresTextWib = expiresAtMs !== null ? formatCapTimestampWib(expiresAtMs) : null;
  const isExpired = expiresAtMs !== null && expiresAtMs <= nowMs;

  const webRaw = extractTag(xml, "web");
  const infographicUrl =
    /^https:\/\/(?:nowcasting\.bmkg\.go\.id|(?:www\.)?bmkg\.go\.id)\/.+\.(?:jpe?g|png|webp)(?:\?.*)?$/i.test(
      webRaw,
    )
      ? webRaw
      : null;

  return {
    severity,
    expiresAtMs,
    expiresTextWib,
    infographicUrl,
    isExpired,
  };
}

async function downloadCapInfographic(
  fetchFn: typeof safeFetchExternal,
  imageUrl: string,
): Promise<Buffer | null> {
  try {
    const resp = await fetchFn(imageUrl, {
      allowedDomains: ["nowcasting.bmkg.go.id", "www.bmkg.go.id", "bmkg.go.id"],
      headers: { "User-Agent": PUBLIC_INFO_USER_AGENT },
      signal: AbortSignal.timeout(8_000),
    });
    if (!resp.ok) {
      await resp.body?.cancel();
      return null;
    }
    const contentType = (resp.headers.get("content-type") ?? "").toLowerCase();
    if (!contentType.startsWith("image/")) {
      await resp.body?.cancel();
      return null;
    }
    const contentLen = Number.parseInt(resp.headers.get("content-length") ?? "0", 10);
    if (Number.isFinite(contentLen) && contentLen > MAX_CAP_IMAGE_BYTES) {
      await resp.body?.cancel();
      return null;
    }
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.byteLength === 0 || buf.byteLength > MAX_CAP_IMAGE_BYTES) return null;
    return buf;
  } catch {
    return null;
  }
}

export async function fetchBmkgCapDetail(
  fetchFn: typeof safeFetchExternal,
  alertLink: string,
  now = new Date(),
): Promise<BmkgCapDetail | null> {
  const cleanLink = alertLink.trim();
  if (!/^https:\/\/(?:www\.)?bmkg\.go\.id\//i.test(cleanLink)) {
    return null;
  }

  try {
    const resp = await fetchFn(cleanLink, {
      allowedDomains: ["www.bmkg.go.id", "bmkg.go.id"],
      headers: {
        Accept: "application/xml, text/xml",
        "User-Agent": PUBLIC_INFO_USER_AGENT,
      },
      signal: AbortSignal.timeout(8_000),
    });
    if (!resp.ok) {
      await resp.body?.cancel();
      return null;
    }
    const xml = await resp.text();
    const parsed = parseBmkgCapXml(xml, now.getTime());
    const infographicBuffer =
      !parsed.isExpired && parsed.infographicUrl
        ? await downloadCapInfographic(fetchFn, parsed.infographicUrl)
        : null;

    return {
      ...parsed,
      infographicBuffer,
    };
  } catch {
    return null;
  }
}

export interface LiveWeatherFilterInput {
  rawFilter: string;
  groupProvinces: readonly string[] | null;
  isGroupDefaultJava: boolean;
}

export function resolveLiveWeatherTarget(input: LiveWeatherFilterInput): {
  targetProvinces: readonly string[];
  filterLabel: string;
} {
  const trimmed = input.rawFilter.trim();
  if (trimmed) {
    const parsed = parseProvinceCommandInput(trimmed);
    if (parsed.ok && parsed.value === null) {
      return {
        targetProvinces: DEFAULT_BMKG_JAVA_PROVINCES,
        filterLabel: "Pulau Jawa (6 provinsi)",
      };
    }
    if (parsed.ok && parsed.value && parsed.value.length > 0) {
      return {
        targetProvinces: parsed.value,
        filterLabel: parsed.label,
      };
    }
    return {
      targetProvinces: ALL_BMKG_PROVINCES,
      filterLabel: trimmed,
    };
  }

  if (input.groupProvinces !== null) {
    if (input.groupProvinces.length === 0) {
      return {
        targetProvinces: ALL_BMKG_PROVINCES,
        filterLabel: "Seluruh Indonesia (grup ini mode gempa saja)",
      };
    }
    return {
      targetProvinces: input.groupProvinces,
      filterLabel: input.isGroupDefaultJava
        ? "Default Pulau Jawa"
        : `${String(input.groupProvinces.length)} provinsi grup`,
    };
  }

  return {
    targetProvinces: DEFAULT_BMKG_JAVA_PROVINCES,
    filterLabel: "Pulau Jawa (Default)",
  };
}

export function filterWeatherAlertsByProvinces(
  alerts: readonly BmkgWeatherAlert[],
  targetProvinces: readonly string[],
): BmkgWeatherAlert[] {
  return alerts.filter((alert) =>
    matchesAnyBmkgProvince(alert.province || alert.title, targetProvinces),
  );
}

export function partitionFreshWeatherAlerts(
  weatherAlerts: readonly BmkgWeatherAlert[] | null,
  existingGuids: readonly string[],
  maxAgeMs: number,
  nowMs: number,
  parseOid: (rawGuid: string) => { timestampMs: number; provSeq: string } | null,
): { freshWeatherAlerts: BmkgWeatherAlert[]; migratedOrNewKeys: string[] } {
  const seenSet = new Set(existingGuids);
  const legacyOids: { timestampMs: number; provSeq: string }[] = [];
  for (const storedKey of existingGuids) {
    const parsedOid = parseOid(storedKey);
    if (parsedOid) legacyOids.push(parsedOid);
  }

  const freshWeatherAlerts: BmkgWeatherAlert[] = [];
  const migratedOrNewKeys: string[] = [];

  if (!weatherAlerts) return { freshWeatherAlerts, migratedOrNewKeys };

  for (const alert of weatherAlerts) {
    const alertOid = alert.rawGuid ? parseOid(alert.rawGuid) : null;
    const matchedLegacyOid =
      alertOid !== null &&
      legacyOids.some(
        (legacy) =>
          legacy.provSeq === alertOid.provSeq &&
          Math.abs(alertOid.timestampMs - legacy.timestampMs) <= maxAgeMs,
      );
    const alreadySeen =
      seenSet.has(alert.guid) ||
      seenSet.has(alert.contentHash) ||
      (alert.rawGuid.length > 0 && seenSet.has(alert.rawGuid)) ||
      matchedLegacyOid;

    if (!seenSet.has(alert.guid)) {
      migratedOrNewKeys.push(alert.guid);
      seenSet.add(alert.guid);
    }
    if (!seenSet.has(alert.contentHash)) {
      migratedOrNewKeys.push(alert.contentHash);
      seenSet.add(alert.contentHash);
    }

    if (!alreadySeen) {
      const isRecent = alert.pubDateMs === null || nowMs - alert.pubDateMs <= maxAgeMs;
      if (isRecent) freshWeatherAlerts.push(alert);
    }
  }

  return { freshWeatherAlerts, migratedOrNewKeys };
}

export function parseSeenWeatherGuids(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is string => typeof item === "string" && item.length > 0);
}

export async function sendBmkgGroupPayload(
  socket: WASocket,
  groupJid: string,
  caption: string,
  imageBuffer: Buffer | null | undefined,
  logContext: Record<string, unknown>,
  failMessage: string,
  mimetype: "image/jpeg" | "image/png" = "image/jpeg",
): Promise<boolean> {
  try {
    if (imageBuffer) {
      await socket.sendMessage(groupJid, {
        image: imageBuffer,
        mimetype,
        caption,
      });
    } else {
      await socket.sendMessage(groupJid, { text: caption });
    }
    return true;
  } catch (err: unknown) {
    logger.warn({ err, groupJid, ...logContext }, failMessage);
    return false;
  }
}
