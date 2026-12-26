import { AppUserError } from "../../../errors/appUserError";
import { uiBullet, uiHeader } from "../../../utils/mobileUi";
import type { safeFetchExternal } from "../../../utils/urlValidator";
import { PUBLIC_INFO_USER_AGENT } from "../public/publicInfo.types";
import { buildGoogleMapsUrl } from "./bmkgFeed.helper";

const INATEWS_DATAGEMPA_URL = "https://bmkg-content-inatews.storage.googleapis.com/datagempa.json";
const INATEWS_TSUNAMI_URL =
  "https://bmkg-content-inatews.storage.googleapis.com/last30tsunamievent.xml";
const INATEWS_LIVE30_URL = "https://bmkg-content-inatews.storage.googleapis.com/live30event.xml";
const BMKG_PM25_URL = "https://www.bmkg.go.id/publik/pm25";
const MAX_BMKG_IMAGE_BYTES = 8 * 1024 * 1024;

export interface InatewsDataGempaDetail {
  eventId: string | null;
  instruction: string | null;
  sent: string | null;
}

export interface InatewsTsunamiAlert {
  dedupKey: string;
  identifier: string;
  eventId: string;
  sent: string;
  msgType: string;
  subject: string;
  headline: string;
  description: string;
  instruction: string;
  magnitude: string;
  depth: string;
  area: string;
  coords: string;
}

export interface BmkgPm25Station {
  location: string;
  lat: number;
  lon: number;
  time: string;
  pm25: number;
  category: string;
}

export interface InatewsRealtimeGempaItem {
  eventId: string;
  status: string;
  waktu: string;
  lintang: string;
  bujur: string;
  dalam: string;
  mag: string;
  area: string;
}

export type BmkgSatelliteMode = "awan" | "hujan" | "hotspot";

function extractXmlTag(block: string, tag: string): string {
  const regex = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i");
  const match = regex.exec(block);
  return match?.[1]?.replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/i, "$1").trim() ?? "";
}

export async function fetchInatewsDataGempa(
  fetchFn: typeof safeFetchExternal,
): Promise<InatewsDataGempaDetail | null> {
  try {
    const resp = await fetchFn(INATEWS_DATAGEMPA_URL, {
      allowedDomains: ["bmkg-content-inatews.storage.googleapis.com"],
      headers: { Accept: "application/json", "User-Agent": PUBLIC_INFO_USER_AGENT },
      signal: AbortSignal.timeout(7_000),
    });
    if (!resp.ok) {
      await resp.body?.cancel();
      return null;
    }
    const json = (await resp.json()) as {
      sent?: string;
      info?: { eventid?: string; instruction?: string };
    };
    return {
      eventId: json.info?.eventid?.trim() ?? null,
      instruction: json.info?.instruction?.trim() ?? null,
      sent: json.sent?.trim() ?? null,
    };
  } catch {
    return null;
  }
}

export function parseInatewsTsunamiXml(xml: string): InatewsTsunamiAlert[] {
  const blocks = xml.match(/<alert\b[\s\S]*?<\/alert>/gi) ?? [];
  const results: InatewsTsunamiAlert[] = [];

  for (const block of blocks) {
    const identifier = extractXmlTag(block, "identifier");
    const eventId = extractXmlTag(block, "eventid") || identifier;
    const sent = extractXmlTag(block, "sent");
    const msgType = extractXmlTag(block, "msgType") || "Alert";
    const subject = extractXmlTag(block, "subject") || "Warning Tsunami";
    const headline = extractXmlTag(block, "headline");
    const description = extractXmlTag(block, "description");
    const instruction = extractXmlTag(block, "instruction");
    const magnitude = extractXmlTag(block, "magnitude") || "-";
    const depth = extractXmlTag(block, "depth") || "-";
    const area = extractXmlTag(block, "area") || "-";
    const lat = extractXmlTag(block, "latitude");
    const lon = extractXmlTag(block, "longitude");
    const coords = lat && lon ? `${lat}, ${lon}` : "-";

    if (!identifier && !eventId) continue;
    const dedupKey = `tsunami:${identifier || eventId}:${subject}:${sent}`
      .toLowerCase()
      .replace(/\s+/g, "_");
    results.push({
      dedupKey,
      identifier,
      eventId,
      sent,
      msgType,
      subject,
      headline,
      description,
      instruction,
      magnitude,
      depth,
      area,
      coords,
    });
  }

  return results;
}

export async function fetchInatewsTsunamiAlerts(
  fetchFn: typeof safeFetchExternal,
): Promise<InatewsTsunamiAlert[]> {
  const resp = await fetchFn(INATEWS_TSUNAMI_URL, {
    allowedDomains: ["bmkg-content-inatews.storage.googleapis.com"],
    headers: { Accept: "application/xml, text/xml", "User-Agent": PUBLIC_INFO_USER_AGENT },
    signal: AbortSignal.timeout(8_000),
  });
  if (!resp.ok) {
    await resp.body?.cancel();
    throw new AppUserError("Gagal mengambil data peringatan tsunami BMKG saat ini.");
  }
  return parseInatewsTsunamiXml(await resp.text());
}

export function formatTsunamiAlertBroadcast(alert: InatewsTsunamiAlert): string {
  const mapsUrl = buildGoogleMapsUrl(alert.coords);
  const lines = [
    uiHeader(`${alert.subject.toUpperCase()} - BMKG`),
    ...(alert.headline ? [`*${alert.headline}*`] : []),
    "",
    `Status: *${alert.msgType}*`,
    `Waktu: ${alert.sent || "-"}`,
    `Magnitudo: *${alert.magnitude} SR*`,
    `Kedalaman: ${alert.depth}`,
    `Wilayah: ${alert.area}`,
    ...(mapsUrl ? ["", `Peta Lokasi: ${mapsUrl}`] : []),
    ...(alert.instruction ? ["", `Arahan: ${alert.instruction}`] : []),
    "",
    "_Sumber: BMKG Indonesia · Ketik *.bmkg off* untuk mematikan_",
  ];
  return lines.join("\n");
}

export async function fetchBmkgPm25(fetchFn: typeof safeFetchExternal): Promise<BmkgPm25Station[]> {
  const resp = await fetchFn(BMKG_PM25_URL, {
    allowedDomains: ["www.bmkg.go.id", "bmkg.go.id"],
    headers: { Accept: "application/json", "User-Agent": PUBLIC_INFO_USER_AGENT },
    signal: AbortSignal.timeout(8_000),
  });
  if (!resp.ok) {
    await resp.body?.cancel();
    throw new AppUserError("Gagal mengambil data kualitas udara PM2.5 BMKG.");
  }
  const rows = (await resp.json()) as Partial<BmkgPm25Station>[];
  if (!Array.isArray(rows)) {
    throw new AppUserError("Format data PM2.5 BMKG tidak valid.");
  }
  return rows
    .filter(
      (r): r is BmkgPm25Station => typeof r.location === "string" && typeof r.pm25 === "number",
    )
    .sort((a, b) => b.pm25 - a.pm25);
}

export function isUnhealthyPm25Category(category: string): boolean {
  const lower = category.toLowerCase();
  return lower.includes("tidak sehat") || lower.includes("berbahaya");
}

export function buildPm25StateKey(location: string, category: string): string {
  const locSlug = location
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
  const catSlug = category
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
  return `pm25:${locSlug}:${catSlug}`;
}

function formatPm25Badge(category: string): string {
  const lower = category.toLowerCase();
  if (lower.includes("berbahaya")) return "[BERBAHAYA]";
  if (lower.includes("sangat tidak sehat")) return "[SANGAT TIDAK SEHAT]";
  if (lower.includes("tidak sehat")) return "[TIDAK SEHAT]";
  if (lower.includes("sedang")) return "[SEDANG]";
  return "[BAIK]";
}

export function formatPm25Report(
  stations: readonly BmkgPm25Station[],
  filterQuery?: string,
): string {
  const q = (filterQuery ?? "").trim().toLowerCase();
  const matched = q
    ? stations.filter((s) => s.location.toLowerCase().includes(q))
    : stations.slice(0, 12);

  if (matched.length === 0) {
    return [
      uiHeader("KUALITAS UDARA"),
      `Stasiun kualitas udara untuk *${filterQuery ?? ""}* tidak ditemukan.`,
      "Ketik *.bmkg udara* untuk melihat daftar stasiun aktif.",
    ].join("\n");
  }

  const lines = matched.map(
    (s, idx) =>
      `${String(idx + 1)}. *${s.location}*\n   ${formatPm25Badge(s.category)} · *${String(s.pm25)} µg/m³*`,
  );

  return [
    uiHeader("KUALITAS UDARA PM2.5"),
    q
      ? `Filter: *${filterQuery ?? ""}*`
      : `Menampilkan ${String(matched.length)} dari ${String(stations.length)} stasiun`,
    "",
    ...lines,
    "",
    "Pantauan Resmi: https://www.bmkg.go.id/kualitas-udara/pm25",
    "_Sumber: BMKG Indonesia (diperbarui tiap jam)_",
  ].join("\n");
}

export function formatPm25AlertBroadcast(stations: readonly BmkgPm25Station[]): string {
  const lines = stations.map(
    (s) => uiBullet(`*${s.location}*: ${formatPm25Badge(s.category)} (${String(s.pm25)} µg/m³)`),
  );
  return [
    uiHeader("PERINGATAN KUALITAS UDARA"),
    "Terdeteksi peningkatan polusi udara di lokasi berikut:",
    "",
    ...lines,
    "",
    "Pantauan Resmi: https://www.bmkg.go.id/kualitas-udara/pm25",
    "_Gunakan masker di luar ruangan · *.bmkg udara* · Sumber: BMKG Indonesia_",
  ].join("\n");
}

export async function fetchBmkgSatelliteImage(
  fetchFn: typeof safeFetchExternal,
  mode: BmkgSatelliteMode,
): Promise<{ buffer: Buffer; title: string; caption: string }> {
  const candidates: readonly { url: string; title: string; caption: string }[] =
    mode === "hujan"
      ? [
          {
            url: "https://inderaja.bmkg.go.id/IMAGE/HIMA/H09_RP_Indonesia.png",
            title: "Citra Satelit Potensi Hujan",
            caption: [
              uiHeader("SATELIT POTENSI HUJAN"),
              "Warna merah/ungu menandakan potensi hujan lebat.",
              "",
              "Laman Resmi: https://www.bmkg.go.id/cuaca/satelit",
              "_Sumber: BMKG Indonesia_",
            ].join("\n"),
          },
          {
            url: "https://inderaja.bmkg.go.id/IMAGE/HIMA/H08_RP_Indonesia.png",
            title: "Citra Satelit Potensi Hujan",
            caption: [
              uiHeader("SATELIT POTENSI HUJAN"),
              "Warna merah/ungu menandakan potensi hujan lebat.",
              "",
              "Laman Resmi: https://www.bmkg.go.id/cuaca/satelit",
              "_Sumber: BMKG Indonesia_",
            ].join("\n"),
          },
        ]
      : mode === "hotspot"
        ? [
            {
              url: "https://inderaja.bmkg.go.id/IMAGE/HOTSPOT/Hotspot_Indonesia.png",
              title: "Peta Titik Panas (Karhutla)",
              caption: [
                uiHeader("PETA TITIK PANAS"),
                "Sebaran titik panas terbaru dari pantauan satelit.",
                "",
                "Laman Resmi: https://www.bmkg.go.id/cuaca/satelit",
                "_Sumber: BMKG Indonesia_",
              ].join("\n"),
            },
          ]
        : [
            {
              url: "https://inderaja.bmkg.go.id/IMAGE/HIMA/H09_EH_Indonesia.png",
              title: "Citra Satelit Awan",
              caption: [
                uiHeader("SATELIT SEBARAN AWAN"),
                "Warna oranye/merah menandakan awan hujan tebal.",
                "",
                "Laman Resmi: https://www.bmkg.go.id/cuaca/satelit",
                "_Sumber: BMKG Indonesia_",
              ].join("\n"),
            },
            {
              url: "https://inderaja.bmkg.go.id/IMAGE/HIMA/H08_EH_Indonesia.png",
              title: "Citra Satelit Awan",
              caption: [
                uiHeader("SATELIT SEBARAN AWAN"),
                "Warna oranye/merah menandakan awan hujan tebal.",
                "",
                "Laman Resmi: https://www.bmkg.go.id/cuaca/satelit",
                "_Sumber: BMKG Indonesia_",
              ].join("\n"),
            },
          ];

  for (const candidate of candidates) {
    try {
      const resp = await fetchFn(candidate.url, {
        allowedDomains: ["inderaja.bmkg.go.id"],
        headers: { "User-Agent": PUBLIC_INFO_USER_AGENT },
        signal: AbortSignal.timeout(10_000),
      });
      if (!resp.ok) {
        await resp.body?.cancel();
        continue;
      }
      const ct = (resp.headers.get("content-type") ?? "").toLowerCase();
      if (!ct.startsWith("image/")) {
        await resp.body?.cancel();
        continue;
      }
      const buf = Buffer.from(await resp.arrayBuffer());
      if (buf.byteLength > 0 && buf.byteLength <= MAX_BMKG_IMAGE_BYTES) {
        return { buffer: buf, title: candidate.title, caption: candidate.caption };
      }
    } catch {
      // Coba URL cadangan berikutnya
    }
  }
  throw new AppUserError("Gambar satelit/hotspot BMKG belum tersedia saat ini.");
}

export async function fetchInatewsRealtimeGempa(
  fetchFn: typeof safeFetchExternal,
): Promise<InatewsRealtimeGempaItem[]> {
  const resp = await fetchFn(INATEWS_LIVE30_URL, {
    allowedDomains: ["bmkg-content-inatews.storage.googleapis.com"],
    headers: { Accept: "application/xml, text/xml", "User-Agent": PUBLIC_INFO_USER_AGENT },
    signal: AbortSignal.timeout(8_000),
  });
  if (!resp.ok) {
    await resp.body?.cancel();
    throw new AppUserError("Gagal mengambil daftar gempa terkini BMKG.");
  }
  const xml = await resp.text();
  const blocks = xml.match(/<gempa\b[^>]*>[\s\S]*?<\/gempa>/gi) ?? [];
  return blocks.slice(0, 8).map((block) => ({
    eventId: extractXmlTag(block, "eventid"),
    status: extractXmlTag(block, "status"),
    waktu: extractXmlTag(block, "waktu"),
    lintang: extractXmlTag(block, "lintang"),
    bujur: extractXmlTag(block, "bujur"),
    dalam: extractXmlTag(block, "dalam"),
    mag: extractXmlTag(block, "mag"),
    area: extractXmlTag(block, "area"),
  }));
}

function formatUtcTextToWib(rawUtc: string): string {
  const normalized = rawUtc.trim().replace(" ", "T");
  const iso = /Z$|[+-]\d{2}:?\d{2}$/i.test(normalized) ? normalized : `${normalized}Z`;
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return rawUtc.trim() || "-";
  const fmt = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(parsed));
  return `${fmt} WIB`;
}

export function formatRealtimeGempaList(items: readonly InatewsRealtimeGempaItem[]): string {
  if (items.length === 0) {
    return `${uiHeader("GEMPA TERKINI BMKG")}\nData gempa terkini sedang kosong.`;
  }
  const rows = items.slice(0, 8).map((g, idx) => {
    const mapsUrl = buildGoogleMapsUrl(`${g.lintang}, ${g.bujur}`);
    const statusBadge = g.status.toLowerCase().includes("confirm") ? "[TERKONFIRMASI]" : "[AWAL]";
    return [
      `${String(idx + 1)}. ${statusBadge} *M ${g.mag}* - ${g.area}`,
      `   Waktu: ${formatUtcTextToWib(g.waktu)}`,
      `   Kedalaman: ${g.dalam} km`,
      ...(mapsUrl ? [`   Peta: ${mapsUrl}`] : []),
    ].join("\n");
  });
  return [
    uiHeader("GEMPA REALTIME BMKG"),
    "",
    rows.join("\n\n"),
    "",
    "_Termasuk gempa kecil yang tidak dirasakan · Sumber: BMKG Indonesia_",
  ].join("\n");
}
