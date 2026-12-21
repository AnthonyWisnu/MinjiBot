import { AppUserError } from "../../../errors/appUserError";
import type { BoundedTtlCache } from "../../../utils/ttlCache";
import type { safeFetchExternal } from "../../../utils/urlValidator";
import {
  type CityDistanceInfo,
  type CuacaInfo,
  type GempaInfo,
  PUBLIC_INFO_USER_AGENT,
  type WikipediaSummaryInfo,
  describeWmoCode,
  haversineKm,
} from "./publicInfo.types";

interface BmkgAutoGempaResponse {
  Infogempa?: {
    gempa?: {
      Tanggal?: string;
      Jam?: string;
      DateTime?: string;
      Magnitude?: string;
      Kedalaman?: string;
      Coordinates?: string;
      Wilayah?: string;
      Potensi?: string;
      Dirasakan?: string;
      Shakemap?: string;
    };
  };
}

async function fetchBmkgShakemapImage(
  fetchFn: typeof safeFetchExternal,
  shakemapFile: string,
): Promise<Buffer | null> {
  const candidates: readonly { url: string; allowedDomains: readonly string[] }[] = [
    {
      url: `https://bmkg-content-inatews.storage.googleapis.com/${shakemapFile}`,
      allowedDomains: ["bmkg-content-inatews.storage.googleapis.com"],
    },
    {
      url: `https://cdn.bmkg.go.id/${shakemapFile}`,
      allowedDomains: ["cdn.bmkg.go.id"],
    },
  ];

  for (const candidate of candidates) {
    try {
      const imgResp = await fetchFn(candidate.url, {
        allowedDomains: candidate.allowedDomains,
        headers: { "User-Agent": PUBLIC_INFO_USER_AGENT },
        signal: AbortSignal.timeout(8_000),
      });
      if (!imgResp.ok) {
        await imgResp.body?.cancel();
        continue;
      }
      const contentType = (imgResp.headers.get("content-type") ?? "").toLowerCase();
      if (!contentType.startsWith("image/")) {
        await imgResp.body?.cancel();
        continue;
      }
      const buf = Buffer.from(await imgResp.arrayBuffer());
      if (buf.byteLength > 0) return buf;
    } catch {
      // Lanjut ke mirror CDN Shakemap berikutnya
    }
  }

  return null;
}

export async function fetchBmkgGempaFresh(fetchFn: typeof safeFetchExternal): Promise<GempaInfo> {
  let resp: Response | null = null;
  try {
    resp = await fetchFn("https://data.bmkg.go.id/DataMKG/TEWS/autogempa.json", {
      allowedDomains: ["data.bmkg.go.id"],
      headers: { Accept: "application/json", "User-Agent": PUBLIC_INFO_USER_AGENT },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    resp = null;
  }

  if (!resp?.ok) {
    await resp?.body?.cancel();
    resp = await fetchFn("https://www.bmkg.go.id/publik/gempa", {
      allowedDomains: ["www.bmkg.go.id", "bmkg.go.id"],
      headers: { Accept: "application/json", "User-Agent": PUBLIC_INFO_USER_AGENT },
      signal: AbortSignal.timeout(10_000),
    });
  }
  if (!resp.ok) throw new AppUserError("Gagal mengambil data gempa terkini dari BMKG.");

  const json = (await resp.json()) as BmkgAutoGempaResponse;
  const g = json.Infogempa?.gempa;
  if (!g) throw new AppUserError("Data gempa BMKG tidak tersedia saat ini.");

  const shakemapBuffer =
    g.Shakemap && /^[A-Za-z0-9._-]+$/.test(g.Shakemap)
      ? await fetchBmkgShakemapImage(fetchFn, g.Shakemap)
      : null;

  return {
    tanggal: g.Tanggal ?? "-",
    jam: g.Jam ?? "-",
    magnitude: g.Magnitude ?? "-",
    kedalaman: g.Kedalaman ?? "-",
    koordinat: g.Coordinates ?? "-",
    wilayah: g.Wilayah ?? "-",
    potensi: g.Potensi ?? "-",
    dirasakan: g.Dirasakan ?? "-",
    shakemapBuffer,
    dateTime: g.DateTime ?? `${g.Tanggal ?? ""}|${g.Jam ?? ""}|${g.Coordinates ?? ""}`,
  };
}

export async function fetchInfoGempa(
  fetchFn: typeof safeFetchExternal,
  gempaCache: BoundedTtlCache<GempaInfo>,
): Promise<GempaInfo> {
  const cached = gempaCache.get("latest");
  if (cached) return cached;

  const info = await fetchBmkgGempaFresh(fetchFn);
  gempaCache.set("latest", info);
  return info;
}

export async function geocodeCityLocation(
  fetchFn: typeof safeFetchExternal,
  city: string,
): Promise<{ name: string; country: string; latitude: number; longitude: number }> {
  try {
    const resp = await fetchFn(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=id&format=json`,
      {
        allowedDomains: ["geocoding-api.open-meteo.com"],
        headers: { Accept: "application/json", "User-Agent": PUBLIC_INFO_USER_AGENT },
        signal: AbortSignal.timeout(4_000),
      },
    );
    if (resp.ok) {
      const json = (await resp.json()) as {
        results?: {
          name: string;
          country?: string;
          admin1?: string;
          latitude: number;
          longitude: number;
        }[];
      };
      const first = json.results?.[0];
      if (first) {
        return {
          name: first.admin1 ? `${first.name}, ${first.admin1}` : first.name,
          country: first.country ?? "-",
          latitude: first.latitude,
          longitude: first.longitude,
        };
      }
    }
  } catch {
    // Fallback to Nominatim
  }

  const nomResp = await fetchFn(
    `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(city)}&format=json&limit=1&accept-language=id`,
    {
      allowedDomains: ["nominatim.openstreetmap.org"],
      headers: { Accept: "application/json", "User-Agent": PUBLIC_INFO_USER_AGENT },
      signal: AbortSignal.timeout(8_000),
    },
  );
  if (!nomResp.ok)
    throw new AppUserError("Layanan peta/cuaca sedang sibuk. Coba lagi sebentar ya.");

  const nomResults = (await nomResp.json()) as {
    display_name?: string;
    name?: string;
    lat?: string;
    lon?: string;
  }[];
  const hit = nomResults[0];
  const lat = hit?.lat ? Number.parseFloat(hit.lat) : Number.NaN;
  const lon = hit?.lon ? Number.parseFloat(hit.lon) : Number.NaN;
  if (!hit || Number.isNaN(lat) || Number.isNaN(lon))
    throw new AppUserError(`Lokasi *${city}* tidak ditemukan.`);

  const parts = (hit.display_name ?? city)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    name: parts.slice(0, 2).join(", ") || (hit.name ?? city),
    country: parts[parts.length - 1] ?? "-",
    latitude: lat,
    longitude: lon,
  };
}

export async function fetchInfoCuaca(
  fetchFn: typeof safeFetchExternal,
  cuacaCache: BoundedTtlCache<CuacaInfo>,
  rawCity: string,
): Promise<CuacaInfo> {
  const city = rawCity.trim();
  if (city.length < 2 || city.length > 60) {
    throw new AppUserError("Masukkan nama kota yang valid. Contoh: *.infocuaca Surabaya*");
  }
  const cacheKey = city.toLowerCase();
  const cached = cuacaCache.get(cacheKey);
  if (cached) return cached;

  const loc = await geocodeCityLocation(fetchFn, city);
  const resp = await fetchFn(
    `https://api.open-meteo.com/v1/forecast?latitude=${String(loc.latitude)}&longitude=${String(loc.longitude)}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&timezone=auto`,
    {
      allowedDomains: ["api.open-meteo.com"],
      headers: { Accept: "application/json", "User-Agent": PUBLIC_INFO_USER_AGENT },
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!resp.ok) throw new AppUserError("Gagal mengambil data cuaca terkini.");

  const json = (await resp.json()) as {
    timezone?: string;
    current?: {
      temperature_2m?: number;
      apparent_temperature?: number;
      relative_humidity_2m?: number;
      wind_speed_10m?: number;
      weather_code?: number;
    };
  };
  const cur = json.current;
  if (!cur) throw new AppUserError("Data cuaca untuk kota tersebut tidak tersedia.");

  const result: CuacaInfo = {
    cityName: loc.name,
    country: loc.country,
    temperatureC: cur.temperature_2m ?? 0,
    feelsLikeC: cur.apparent_temperature ?? cur.temperature_2m ?? 0,
    humidityPct: cur.relative_humidity_2m ?? 0,
    windKmh: cur.wind_speed_10m ?? 0,
    condition: describeWmoCode(cur.weather_code ?? 0),
    timezone: json.timezone ?? "Asia/Jakarta",
  };
  cuacaCache.set(cacheKey, result);
  return result;
}

export async function computeCityDistance(
  fetchFn: typeof safeFetchExternal,
  rawCity1: string,
  rawCity2: string,
): Promise<CityDistanceInfo> {
  const c1 = rawCity1.trim();
  const c2 = rawCity2.trim();
  if (!c1 || !c2) throw new AppUserError("Format salah. Gunakan: *.jarak Jakarta | Surabaya*");

  const [loc1, loc2] = await Promise.all([
    geocodeCityLocation(fetchFn, c1),
    geocodeCityLocation(fetchFn, c2),
  ]);
  const km = haversineKm(loc1.latitude, loc1.longitude, loc2.latitude, loc2.longitude);
  return {
    fromName: `${loc1.name} (${loc1.country})`,
    toName: `${loc2.name} (${loc2.country})`,
    distanceKm: km,
    distanceMiles: km * 0.621371,
    estCarHours: km / 65,
    estFlightHours: km / 780 + 0.5,
  };
}

export async function fetchWikipediaSummary(
  fetchFn: typeof safeFetchExternal,
  wikiCache: BoundedTtlCache<WikipediaSummaryInfo>,
  rawQuery: string,
): Promise<WikipediaSummaryInfo> {
  const query = rawQuery.trim();
  if (query.length < 2 || query.length > 100) {
    throw new AppUserError("Masukkan kata kunci Wikipedia. Contoh: *.wikipedia Majapahit*");
  }
  const cacheKey = query.toLowerCase();
  const cached = wikiCache.get(cacheKey);
  if (cached) return cached;

  for (const lang of ["id", "en"] as const) {
    const domain = `${lang}.wikipedia.org`;
    const searchResp = await fetchFn(
      `https://${domain}/w/api.php?action=opensearch&search=${encodeURIComponent(query)}&limit=1&format=json`,
      {
        allowedDomains: [domain],
        headers: { Accept: "application/json", "User-Agent": PUBLIC_INFO_USER_AGENT },
        signal: AbortSignal.timeout(8_000),
      },
    );
    if (!searchResp.ok) continue;

    const searchData = (await searchResp.json()) as [string?, string[]?];
    const topTitle = searchData[1]?.[0];
    if (!topTitle) continue;

    const summaryResp = await fetchFn(
      `https://${domain}/api/rest_v1/page/summary/${encodeURIComponent(topTitle.replace(/\s+/g, "_"))}`,
      {
        allowedDomains: [domain],
        headers: { Accept: "application/json", "User-Agent": PUBLIC_INFO_USER_AGENT },
        signal: AbortSignal.timeout(8_000),
      },
    );
    if (!summaryResp.ok) continue;

    const sumJson = (await summaryResp.json()) as {
      title?: string;
      extract?: string;
      content_urls?: { desktop?: { page?: string } };
    };
    if (!sumJson.extract) continue;

    const result: WikipediaSummaryInfo = {
      title: sumJson.title ?? topTitle,
      extract: sumJson.extract.slice(0, 1200),
      pageUrl:
        sumJson.content_urls?.desktop?.page ??
        `https://${domain}/wiki/${encodeURIComponent(topTitle.replace(/\s+/g, "_"))}`,
      lang,
    };
    wikiCache.set(cacheKey, result);
    return result;
  }

  throw new AppUserError(`Artikel Wikipedia untuk *${query}* tidak ditemukan.`);
}
