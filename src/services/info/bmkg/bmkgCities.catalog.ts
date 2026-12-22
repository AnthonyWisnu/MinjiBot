export interface BmkgCityEntry {
  city: string;
  province: string;
  adm4: string | null;
  lat: number;
  lon: number;
  aliases?: readonly string[];
}

export const BMKG_PROVINCE_CAPITALS: readonly BmkgCityEntry[] = [
  { city: "Banda Aceh", province: "Aceh", adm4: "11.71.01.2001", lat: 5.5483, lon: 95.3238 },
  { city: "Medan", province: "Sumatera Utara", adm4: "12.71.01.1001", lat: 3.5952, lon: 98.6722 },
  {
    city: "Padang",
    province: "Sumatera Barat",
    adm4: "13.71.01.1001",
    lat: -0.9471,
    lon: 100.4172,
  },
  { city: "Pekanbaru", province: "Riau", adm4: "14.71.02.1001", lat: 0.5071, lon: 101.4478 },
  {
    city: "Tanjungpinang",
    province: "Kepulauan Riau",
    adm4: "21.72.01.1001",
    lat: 0.9188,
    lon: 104.4557,
    aliases: ["tanjung pinang"],
  },
  { city: "Jambi", province: "Jambi", adm4: "15.71.01.1001", lat: -1.6101, lon: 103.6131 },
  {
    city: "Palembang",
    province: "Sumatera Selatan",
    adm4: "16.71.01.1001",
    lat: -2.9761,
    lon: 104.7754,
  },
  {
    city: "Pangkalpinang",
    province: "Kepulauan Bangka Belitung",
    adm4: "19.71.02.1001",
    lat: -2.1316,
    lon: 106.1169,
    aliases: ["pangkal pinang", "bangka"],
  },
  { city: "Bengkulu", province: "Bengkulu", adm4: "17.71.01.1001", lat: -3.7928, lon: 102.2608 },
  {
    city: "Bandar Lampung",
    province: "Lampung",
    adm4: "18.71.03.1001",
    lat: -5.4292,
    lon: 105.2611,
    aliases: ["lampung"],
  },
  { city: "Serang", province: "Banten", adm4: "36.73.01.1001", lat: -6.1104, lon: 106.1639 },
  {
    city: "Jakarta",
    province: "DKI Jakarta",
    adm4: "31.71.03.1001",
    lat: -6.2088,
    lon: 106.8456,
    aliases: ["dki", "dki jakarta", "jkt", "jakarta pusat"],
  },
  {
    city: "Bandung",
    province: "Jawa Barat",
    adm4: "32.73.01.1001",
    lat: -6.9175,
    lon: 107.6191,
    aliases: ["bdg"],
  },
  {
    city: "Semarang",
    province: "Jawa Tengah",
    adm4: "33.74.01.1001",
    lat: -6.9667,
    lon: 110.4167,
    aliases: ["smg"],
  },
  {
    city: "Yogyakarta",
    province: "DI Yogyakarta",
    adm4: "34.71.01.1001",
    lat: -7.7956,
    lon: 110.3695,
    aliases: ["jogja", "diy", "yk"],
  },
  {
    city: "Surabaya",
    province: "Jawa Timur",
    adm4: "35.78.01.1001",
    lat: -7.2575,
    lon: 112.7521,
    aliases: ["sby"],
  },
  {
    city: "Denpasar",
    province: "Bali",
    adm4: "51.71.01.1002",
    lat: -8.6705,
    lon: 115.2126,
    aliases: ["bali", "dps"],
  },
  {
    city: "Mataram",
    province: "Nusa Tenggara Barat",
    adm4: "52.71.02.1001",
    lat: -8.5833,
    lon: 116.1167,
    aliases: ["lombok", "ntb"],
  },
  {
    city: "Kupang",
    province: "Nusa Tenggara Timur",
    adm4: "53.71.01.1001",
    lat: -10.1772,
    lon: 123.607,
    aliases: ["ntt"],
  },
  {
    city: "Pontianak",
    province: "Kalimantan Barat",
    adm4: "61.71.02.1001",
    lat: -0.0263,
    lon: 109.3425,
  },
  {
    city: "Palangka Raya",
    province: "Kalimantan Tengah",
    adm4: "62.71.01.1001",
    lat: -2.2161,
    lon: 113.9139,
    aliases: ["palangkaraya"],
  },
  {
    city: "Banjarmasin",
    province: "Kalimantan Selatan",
    adm4: "63.71.01.1001",
    lat: -3.3186,
    lon: 114.5944,
  },
  {
    city: "Samarinda",
    province: "Kalimantan Timur",
    adm4: "64.72.01.1001",
    lat: -0.4948,
    lon: 117.1436,
  },
  {
    city: "Tanjung Selor",
    province: "Kalimantan Utara",
    adm4: "65.01.05.1001",
    lat: 2.8375,
    lon: 117.3653,
  },
  { city: "Manado", province: "Sulawesi Utara", adm4: "71.71.01.1001", lat: 1.4748, lon: 124.8421 },
  { city: "Gorontalo", province: "Gorontalo", adm4: "75.71.01.1001", lat: 0.5435, lon: 123.0568 },
  { city: "Palu", province: "Sulawesi Tengah", adm4: null, lat: -0.8917, lon: 119.8707 },
  { city: "Mamuju", province: "Sulawesi Barat", adm4: null, lat: -2.6748, lon: 118.8885 },
  {
    city: "Makassar",
    province: "Sulawesi Selatan",
    adm4: "73.71.01.1001",
    lat: -5.1477,
    lon: 119.4327,
    aliases: ["mks", "ujung pandang"],
  },
  { city: "Kendari", province: "Sulawesi Tenggara", adm4: null, lat: -3.9985, lon: 122.513 },
  { city: "Ambon", province: "Maluku", adm4: "81.71.01.2001", lat: -3.6954, lon: 128.1814 },
  { city: "Ternate", province: "Maluku Utara", adm4: "82.71.01.1001", lat: 0.7893, lon: 127.3634 },
  { city: "Jayapura", province: "Papua", adm4: "91.71.01.1001", lat: -2.5916, lon: 140.669 },
  { city: "Manokwari", province: "Papua Barat", adm4: "92.02.12.1001", lat: -0.8615, lon: 134.062 },
  {
    city: "Sorong",
    province: "Papua Barat Daya",
    adm4: "96.71.01.1001",
    lat: -0.8762,
    lon: 131.2558,
  },
  { city: "Merauke", province: "Papua Selatan", adm4: null, lat: -8.4932, lon: 140.4018 },
  { city: "Nabire", province: "Papua Tengah", adm4: "94.01.01.1001", lat: -3.3666, lon: 135.4959 },
  {
    city: "Wamena",
    province: "Papua Pegunungan",
    adm4: "95.01.01.1001",
    lat: -4.0958,
    lon: 138.9491,
  },
];

export const BMKG_EXTRA_MAJOR_CITIES: readonly BmkgCityEntry[] = [
  { city: "Batam", province: "Kepulauan Riau", adm4: "21.71.02.1001", lat: 1.0456, lon: 104.0305 },
  { city: "Tangerang", province: "Banten", adm4: "36.71.01.1001", lat: -6.1702, lon: 106.6403 },
  { city: "Bogor", province: "Jawa Barat", adm4: "32.71.01.1001", lat: -6.5971, lon: 106.806 },
  { city: "Bekasi", province: "Jawa Barat", adm4: "32.75.01.1001", lat: -6.2383, lon: 106.9756 },
  { city: "Depok", province: "Jawa Barat", adm4: "32.76.03.1001", lat: -6.4025, lon: 106.7942 },
  {
    city: "Surakarta",
    province: "Jawa Tengah",
    adm4: "33.72.01.1001",
    lat: -7.5755,
    lon: 110.8243,
    aliases: ["solo"],
  },
  { city: "Malang", province: "Jawa Timur", adm4: "35.73.01.1001", lat: -7.9666, lon: 112.6326 },
  {
    city: "Balikpapan",
    province: "Kalimantan Timur",
    adm4: "64.71.01.1001",
    lat: -1.2379,
    lon: 116.8529,
  },
  { city: "Tarakan", province: "Kalimantan Utara", adm4: "65.71.01.1001", lat: 3.3, lon: 117.6333 },
];

const ALL_CITY_ENTRIES: readonly BmkgCityEntry[] = [
  ...BMKG_PROVINCE_CAPITALS,
  ...BMKG_EXTRA_MAJOR_CITIES,
];

function norm(raw: string): string {
  return raw.toLowerCase().replace(/[.,]/g, "").replace(/\s+/g, " ").trim();
}

export function getCapitalCityByProvince(provinceName: string): BmkgCityEntry | null {
  const key = norm(provinceName);
  return BMKG_PROVINCE_CAPITALS.find((entry) => norm(entry.province) === key) ?? null;
}

export function findBmkgCityEntry(rawQuery: string): BmkgCityEntry | null {
  const key = norm(rawQuery);
  if (!key) return null;

  for (const entry of ALL_CITY_ENTRIES) {
    if (norm(entry.city) === key || norm(entry.province) === key) return entry;
    if (entry.aliases?.some((alias) => norm(alias) === key)) return entry;
  }
  return null;
}
