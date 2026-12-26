import { createHash } from "node:crypto";

import { AppUserError } from "../../../errors/appUserError";
import { uiBoldField, uiField, uiHeader } from "../../../utils/mobileUi";
import type { safeFetchExternal } from "../../../utils/urlValidator";
import { clampText } from "../../../utils/xml";
import { type GempaInfo, PUBLIC_INFO_USER_AGENT } from "../public/publicInfo.types";
import { BMKG_NOWCAST_RSS_URL } from "./bmkg.constants";
import type { BmkgCapDetail } from "./bmkgCap.helper";

const BMKG_OID_REGEX = /^2\.49\.0\.1\.360\.0\.(\d{4})\.(\d{2})\.(\d{2})\.(\d{2})\.(\d{2}\.\d{3})$/;

export interface BmkgWeatherAlert {
  guid: string;
  rawGuid: string;
  contentHash: string;
  title: string;
  province: string;
  description: string;
  link: string;
  pubDateMs: number | null;
}

export function buildGoogleMapsUrl(koordinat: string): string | null {
  const raw = koordinat.trim();
  if (!raw || raw === "-") return null;

  const decimalMatch = /^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/.exec(raw);
  if (decimalMatch?.[1] && decimalMatch[2]) {
    const lat = Number.parseFloat(decimalMatch[1]);
    const lon = Number.parseFloat(decimalMatch[2]);
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lon) &&
      Math.abs(lat) <= 90 &&
      Math.abs(lon) <= 180
    ) {
      return `https://maps.google.com/?q=${String(lat)},${String(lon)}`;
    }
  }

  const compassMatch = /^(\d+(?:\.\d+)?)\s*(LS|LU)\s*[-,\s]\s*(\d+(?:\.\d+)?)\s*(BT|BB)$/i.exec(
    raw,
  );
  if (compassMatch?.[1] && compassMatch[2] && compassMatch[3] && compassMatch[4]) {
    const latMag = Number.parseFloat(compassMatch[1]);
    const lonMag = Number.parseFloat(compassMatch[3]);
    const lat = compassMatch[2].toUpperCase() === "LS" ? -latMag : latMag;
    const lon = compassMatch[4].toUpperCase() === "BB" ? -lonMag : lonMag;
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      return `https://maps.google.com/?q=${String(lat)},${String(lon)}`;
    }
  }

  return null;
}

export function classifyGempaUrgency(info: GempaInfo): {
  tsunamiRisk: boolean;
  highMagnitude: boolean;
  urgent: boolean;
  magnitudeValue: number;
} {
  const potensiLower = info.potensi.toLowerCase();
  const tsunamiRisk =
    potensiLower.includes("tsunami") && !potensiLower.includes("tidak berpotensi tsunami");
  const magnitudeValue = Number.parseFloat(info.magnitude.replace(",", "."));
  const highMagnitude = Number.isFinite(magnitudeValue) && magnitudeValue >= 6.0;
  return {
    tsunamiRisk,
    highMagnitude,
    urgent: tsunamiRisk || highMagnitude,
    magnitudeValue: Number.isFinite(magnitudeValue) ? magnitudeValue : 0,
  };
}

export function parseBmkgOidTimestampAndSuffix(
  rawGuid: string,
): { timestampMs: number; provSeq: string } | null {
  const match = BMKG_OID_REGEX.exec(rawGuid.trim());
  if (!match?.[1] || !match[2] || !match[3] || !match[4] || !match[5]) {
    return null;
  }

  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);
  const hour = Number.parseInt(match[4], 10);
  const timestampMs = Date.UTC(year, month - 1, day, hour);

  if (!Number.isFinite(timestampMs)) return null;
  return { timestampMs, provSeq: match[5] };
}

export function buildStableWeatherAlertKey(link: string, rawGuid: string, title: string): string {
  const cleanLink = link.trim();
  if (cleanLink) {
    try {
      const parsed = new URL(cleanLink);
      const segments = parsed.pathname.split("/").filter(Boolean);
      const lastSegment = segments[segments.length - 1];
      if (lastSegment) {
        return `link:${lastSegment.toLowerCase()}`;
      }
    } catch {
      return `link:${cleanLink.toLowerCase()}`;
    }
    return `link:${cleanLink.toLowerCase()}`;
  }

  const oid = parseBmkgOidTimestampAndSuffix(rawGuid);
  if (oid) {
    return `oid:${oid.provSeq}`;
  }

  return rawGuid.trim() || title.trim();
}

export function buildWeatherContentHash(title: string, description: string): string {
  const normTitle = title.toLowerCase().replace(/\s+/g, " ").trim();
  const normDesc = description.toLowerCase().replace(/\s+/g, " ").trim();
  const digest = createHash("sha256").update(`${normTitle}|${normDesc}`).digest("hex");
  return `hash:${digest.slice(0, 16)}`;
}

function decodeXmlEntities(raw: string): string {
  const withoutCdata = raw.replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/i, "$1");
  return withoutCdata
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .trim();
}

function extractXmlTag(block: string, tagName: string): string {
  const regex = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, "i");
  const match = regex.exec(block);
  if (!match?.[1]) return "";
  return decodeXmlEntities(match[1].trim());
}

function extractProvinceFromTitle(title: string): string {
  const match = /\bdi\s+(.+)$/i.exec(title.trim());
  return match?.[1]?.trim() ?? title.trim();
}

export function parseBmkgNowcastRss(xml: string): BmkgWeatherAlert[] {
  const alerts: BmkgWeatherAlert[] = [];
  const itemRegex = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;

  for (const match of xml.matchAll(itemRegex)) {
    const block = match[1];
    if (!block) continue;

    const title = extractXmlTag(block, "title");
    const description = extractXmlTag(block, "description")
      .replace(/[ \t]+/g, " ")
      .trim();
    const link = extractXmlTag(block, "link");
    const rawGuid = extractXmlTag(block, "guid");
    const guid = buildStableWeatherAlertKey(link, rawGuid, title);
    const contentHash = buildWeatherContentHash(title, description);
    const pubDateRaw = extractXmlTag(block, "pubDate");
    const parsedTime = pubDateRaw ? Date.parse(pubDateRaw) : Number.NaN;
    const pubDateMs = Number.isFinite(parsedTime) ? parsedTime : null;

    if (!guid || !title) continue;
    alerts.push({
      guid,
      rawGuid,
      contentHash,
      title,
      province: extractProvinceFromTitle(title),
      description,
      link,
      pubDateMs,
    });
  }

  return alerts;
}

export async function fetchBmkgWeatherNowcast(
  fetchFn: typeof safeFetchExternal,
): Promise<BmkgWeatherAlert[]> {
  const resp = await fetchFn(BMKG_NOWCAST_RSS_URL, {
    allowedDomains: ["www.bmkg.go.id", "bmkg.go.id"],
    headers: {
      Accept: "application/xml, text/xml, application/rss+xml",
      "User-Agent": PUBLIC_INFO_USER_AGENT,
    },
    signal: AbortSignal.timeout(10_000),
  });

  if (!resp.ok) {
    await resp.body?.cancel();
    throw new AppUserError("Gagal mengambil peringatan dini cuaca BMKG.");
  }

  const xml = await resp.text();
  return parseBmkgNowcastRss(xml);
}

export function formatBmkgGempaMessage(info: GempaInfo, footer: string): string {
  const urgency = classifyGempaUrgency(info);
  const mapsUrl = buildGoogleMapsUrl(info.koordinat);

  const lines: string[] = [];
  if (urgency.tsunamiRisk && urgency.highMagnitude) {
    lines.push(uiHeader("DARURAT GEMPA KUAT & POTENSI TSUNAMI"));
  } else if (urgency.tsunamiRisk) {
    lines.push(uiHeader("PERINGATAN POTENSI TSUNAMI BMKG"));
  } else if (urgency.highMagnitude) {
    lines.push(uiHeader("PERINGATAN GEMPA KUAT BMKG (M>=6.0)"));
  } else {
    lines.push(uiHeader("INFO GEMPA BMKG"));
  }

  if (urgency.urgent) {
    lines.push("Waspada gempa signifikan. Ikuti arahan resmi BMKG / BPBD setempat.");
  }

  lines.push(
    "",
    uiField("Tanggal", info.tanggal),
    uiBoldField("Waktu", info.jam),
    uiBoldField("Magnitudo", `${info.magnitude} SR`),
    uiField("Kedalaman", info.kedalaman),
    uiField("Koordinat", info.koordinat),
    uiField("Wilayah", info.wilayah),
    uiField("Potensi", info.potensi),
    uiField("Dirasakan", info.dirasakan),
    ...(info.instruction ? ["", uiField("Arahan", info.instruction)] : []),
    ...(mapsUrl ? ["", uiField("Peta Lokasi", mapsUrl)] : []),
    "",
    footer,
  );

  return lines.join("\n");
}

export function formatBmkgGempaBroadcast(info: GempaInfo): string {
  return formatBmkgGempaMessage(info, "_Sumber: BMKG Indonesia · Ketik *.bmkg off* untuk mematikan_");
}

export function formatBmkgWeatherBroadcast(
  alert: BmkgWeatherAlert,
  capDetail?: Pick<BmkgCapDetail, "severity" | "expiresTextWib"> | null,
  footer = "_Sumber: BMKG Indonesia · Ketik *.bmkg off* untuk mematikan_",
): string {
  const cleanDescription = clampText(
    alert.description.replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n"),
    650,
    "...",
  );

  const metaLines: string[] = [];
  if (capDetail?.severity) {
    metaLines.push(`Tingkat: *${capDetail.severity}*`);
  }
  if (capDetail?.expiresTextWib) {
    metaLines.push(`Berlaku: s/d ${capDetail.expiresTextWib}`);
  }

  const lines = [
    uiHeader("PERINGATAN CUACA EKSTREM"),
    `*${alert.title}*`,
    ...(metaLines.length > 0 ? ["", ...metaLines] : []),
    "",
    cleanDescription || "Waspada potensi cuaca ekstrem di wilayah ini.",
    "",
    "Peta Peringatan: https://nowcasting.bmkg.go.id/",
    "",
    footer,
  ];

  return lines.join("\n");
}
