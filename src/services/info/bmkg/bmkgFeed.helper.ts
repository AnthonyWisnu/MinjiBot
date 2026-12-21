import { AppUserError } from "../../../errors/appUserError";
import type { safeFetchExternal } from "../../../utils/urlValidator";
import { clampText } from "../../../utils/xml";
import { type GempaInfo, PUBLIC_INFO_USER_AGENT } from "../public/publicInfo.types";
import { BMKG_NOWCAST_RSS_URL } from "./bmkg.constants";

export interface BmkgWeatherAlert {
  guid: string;
  title: string;
  province: string;
  description: string;
  link: string;
  pubDateMs: number | null;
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
    const guid = extractXmlTag(block, "guid") || link || title;
    const pubDateRaw = extractXmlTag(block, "pubDate");
    const parsedTime = pubDateRaw ? Date.parse(pubDateRaw) : Number.NaN;
    const pubDateMs = Number.isFinite(parsedTime) ? parsedTime : null;

    if (!guid || !title) continue;
    alerts.push({
      guid,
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

export function formatBmkgGempaBroadcast(info: GempaInfo): string {
  const potensiLower = info.potensi.toLowerCase();
  const tsunamiRisk =
    potensiLower.includes("tsunami") && !potensiLower.includes("tidak berpotensi tsunami");

  const lines: string[] = ["*[ INFO GEMPA BMKG ]*"];
  if (tsunamiRisk) {
    lines.push("[PERINGATAN POTENSI TSUNAMI]");
  }

  lines.push(
    "",
    `Tanggal   : ${info.tanggal}`,
    `Waktu     : ${info.jam}`,
    `Magnitudo : *${info.magnitude} SR*`,
    `Kedalaman : ${info.kedalaman}`,
    `Koordinat : ${info.koordinat}`,
    `Wilayah   : ${info.wilayah}`,
    `Potensi   : ${info.potensi}`,
    `Dirasakan : ${info.dirasakan}`,
    "",
    "_Sumber: BMKG Indonesia | .bmkg off untuk mematikan_",
  );

  return lines.join("\n");
}

export function formatBmkgWeatherBroadcast(alert: BmkgWeatherAlert): string {
  const cleanDescription = clampText(
    alert.description.replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n"),
    650,
    "...",
  );

  const lines = [
    "*[ PERINGATAN CUACA EKSTREM BMKG ]*",
    `*${alert.title}*`,
    "",
    cleanDescription || "Waspada potensi cuaca ekstrem di wilayah ini.",
    "",
    "_Sumber: BMKG Nowcast | .bmkg off untuk mematikan_",
  ];

  return lines.join("\n");
}
