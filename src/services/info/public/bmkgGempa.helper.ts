import { AppUserError } from "../../../errors/appUserError";
import type { BoundedTtlCache } from "../../../utils/ttlCache";
import type { safeFetchExternal } from "../../../utils/urlValidator";
import { type GempaInfo, PUBLIC_INFO_USER_AGENT } from "./publicInfo.types";

interface BmkgGempaRecord {
  Tanggal?: string;
  Jam?: string;
  DateTime?: string;
  Magnitude?: string;
  Kedalaman?: string;
  Coordinates?: string;
  Lintang?: string;
  Bujur?: string;
  Wilayah?: string;
  Potensi?: string;
  Dirasakan?: string;
  Shakemap?: string;
}

interface BmkgAutoGempaResponse {
  Infogempa?: {
    gempa?: BmkgGempaRecord;
  };
}

interface BmkgGempaListResponse {
  Infogempa?: {
    gempa?: BmkgGempaRecord[];
  };
}

export type GempaListMode = "m5" | "dirasakan";

function normalizeBmkgRecord(g: BmkgGempaRecord, shakemapBuffer: Buffer | null): GempaInfo {
  const koordinat =
    g.Coordinates && g.Coordinates.trim().length > 0
      ? g.Coordinates.trim()
      : g.Lintang && g.Bujur
        ? `${g.Lintang.trim()}, ${g.Bujur.trim()}`
        : "-";

  return {
    tanggal: g.Tanggal ?? "-",
    jam: g.Jam ?? "-",
    magnitude: g.Magnitude ?? "-",
    kedalaman: g.Kedalaman ?? "-",
    koordinat,
    wilayah: g.Wilayah ?? "-",
    potensi: g.Potensi ?? "-",
    dirasakan: g.Dirasakan ?? "-",
    shakemapBuffer,
    dateTime: g.DateTime ?? `${g.Tanggal ?? ""}|${g.Jam ?? ""}|${koordinat}`,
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

  return normalizeBmkgRecord(g, shakemapBuffer);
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

export async function fetchBmkgGempaList(
  fetchFn: typeof safeFetchExternal,
  gempaListCache: BoundedTtlCache<GempaInfo[]>,
  mode: GempaListMode,
): Promise<GempaInfo[]> {
  const cached = gempaListCache.get(mode);
  if (cached) return cached;

  const primaryUrl =
    mode === "m5"
      ? "https://data.bmkg.go.id/DataMKG/TEWS/gempaterkini.json"
      : "https://data.bmkg.go.id/DataMKG/TEWS/gempadirasakan.json";
  const fallbackUrl =
    mode === "m5"
      ? "https://www.bmkg.go.id/publik/gempa/m5"
      : "https://www.bmkg.go.id/publik/gempa/dirasakan";

  let resp: Response | null = null;
  try {
    resp = await fetchFn(primaryUrl, {
      allowedDomains: ["data.bmkg.go.id"],
      headers: { Accept: "application/json", "User-Agent": PUBLIC_INFO_USER_AGENT },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    resp = null;
  }

  if (!resp?.ok) {
    await resp?.body?.cancel();
    resp = await fetchFn(fallbackUrl, {
      allowedDomains: ["www.bmkg.go.id", "bmkg.go.id"],
      headers: { Accept: "application/json", "User-Agent": PUBLIC_INFO_USER_AGENT },
      signal: AbortSignal.timeout(10_000),
    });
  }
  if (!resp.ok) {
    throw new AppUserError("Gagal mengambil daftar gempa terkini dari BMKG.");
  }

  const json = (await resp.json()) as BmkgGempaListResponse;
  const rows = json.Infogempa?.gempa;
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new AppUserError("Daftar gempa BMKG tidak tersedia saat ini.");
  }

  const list = rows.slice(0, 10).map((record) => normalizeBmkgRecord(record, null));
  gempaListCache.set(mode, list);
  return list;
}
