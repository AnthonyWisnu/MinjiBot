export interface AniListMediaResult {
  type: "ANIME" | "MANGA";
  titleRomaji: string;
  titleEnglish: string | null;
  status: string;
  format: string;
  episodesOrChapters: string;
  score: string;
  genres: string[];
  description: string;
  siteUrl: string;
  imageBuffer: Buffer | null;
}

export interface AniListCharacterResult {
  id: number | null;
  nameFull: string;
  nameNative: string | null;
  gender: string | null;
  favourites: number;
  appearances: string[];
  description: string;
  siteUrl: string;
  imageUrl: string | null;
  imageBuffer: Buffer | null;
}

export interface PokemonResult {
  id: number;
  name: string;
  types: string[];
  heightM: number;
  weightKg: number;
  abilities: string[];
  stats: { name: string; value: number }[];
  imageBuffer: Buffer | null;
}

export interface FreeGameEntry {
  title: string;
  genre: string;
  platform: string;
  publisher: string;
  url: string;
}

export interface DogImageResult {
  breed: string;
  imageBuffer: Buffer;
}

export interface HttpCatResult {
  code: number;
  meaning: string;
  imageBuffer: Buffer;
}

export interface IpLookupResult {
  ip: string;
  country: string;
  region: string;
  city: string;
  isp: string;
  org: string;
  asn: string;
  timezone: string;
}

export const HTTP_STATUS_MEANINGS: Record<number, string> = {
  200: "OK - Permintaan berhasil diproses",
  201: "Created - Resource baru berhasil dibuat",
  204: "No Content - Berhasil tanpa isi respons",
  301: "Moved Permanently - Dialihkan permanen",
  302: "Found - Dialihkan sementara",
  304: "Not Modified - Gunakan versi cache",
  400: "Bad Request - Format permintaan tidak valid",
  401: "Unauthorized - Membutuhkan autentikasi",
  403: "Forbidden - Akses ditolak oleh server",
  404: "Not Found - Halaman atau resource tidak ditemukan",
  405: "Method Not Allowed - Metode HTTP tidak diizinkan",
  408: "Request Timeout - Waktu permintaan habis",
  418: "I'm a Teapot - Easter egg RFC 2324",
  429: "Too Many Requests - Terlalu banyak permintaan (rate limit)",
  500: "Internal Server Error - Terjadi kesalahan di server",
  502: "Bad Gateway - Respons upstream tidak valid",
  503: "Service Unavailable - Layanan sedang tidak tersedia",
  504: "Gateway Timeout - Server upstream terlalu lama merespons",
};

export interface GeekNetTransport {
  fetchWithTimeout: (
    url: string,
    options?: { method?: string; headers?: Record<string, string>; body?: string },
  ) => Promise<Response>;
  downloadImageSafe: (url: string | null | undefined) => Promise<Buffer | null>;
}

export function stripHtml(raw: string | null | undefined, maxLen = 420): string {
  if (!raw) return "-";
  const cleaned = raw
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return cleaned.length <= maxLen ? cleaned : `${cleaned.slice(0, maxLen).trim()}...`;
}
