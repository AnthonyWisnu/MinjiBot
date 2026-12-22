export interface GempaInfo {
  tanggal: string;
  jam: string;
  magnitude: string;
  kedalaman: string;
  koordinat: string;
  wilayah: string;
  potensi: string;
  dirasakan: string;
  shakemapBuffer: Buffer | null;
  dateTime?: string;
  instruction?: string;
}

export interface CuacaInfo {
  cityName: string;
  country: string;
  temperatureC: number;
  feelsLikeC: number;
  humidityPct: number;
  windKmh: number;
  condition: string;
  timezone: string;
  source?: "BMKG" | "Open-Meteo";
  observationTime?: string;
}

export interface WikipediaSummaryInfo {
  title: string;
  extract: string;
  pageUrl: string;
  lang: "id" | "en";
}

export interface CityDistanceInfo {
  fromName: string;
  toName: string;
  distanceKm: number;
  distanceMiles: number;
  estCarHours: number;
  estFlightHours: number;
}

export interface GithubProfileInfo {
  login: string;
  name: string;
  bio: string;
  publicRepos: number;
  followers: number;
  following: number;
  location: string;
  company: string;
  createdAt: string;
  htmlUrl: string;
  avatarUrl: string | null;
}

export interface NpmPackageItem {
  name: string;
  version: string;
  description: string;
  author: string;
  npmUrl: string;
}

export interface WhoisDomainInfo {
  domain: string;
  registrar: string;
  statuses: string[];
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  nameservers: string[];
}

export const PUBLIC_INFO_USER_AGENT =
  "MinjiBot/2.0 (https://github.com/AnthonyWisnu/MinjiBot; non-commercial WhatsApp bot)";

const WMO_WEATHER_ID: Record<number, string> = {
  0: "Cerah",
  1: "Cerah Berawan",
  2: "Berawan Sebagian",
  3: "Mendung",
  45: "Berkabut",
  48: "Kabut Tebal",
  51: "Gerimis Ringan",
  53: "Gerimis Sedang",
  55: "Gerimis Lebat",
  61: "Hujan Ringan",
  63: "Hujan Sedang",
  65: "Hujan Lebat",
  71: "Salju Ringan",
  80: "Hujan Lokal Ringan",
  81: "Hujan Lokal Sedang",
  82: "Hujan Lokal Lebat",
  95: "Badai Petir",
  96: "Badai Petir & Hujan Es",
  99: "Badai Petir Ekstrem",
};

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function describeWmoCode(code: number): string {
  return WMO_WEATHER_ID[code] ?? `Kode Cuaca (${String(code)})`;
}
