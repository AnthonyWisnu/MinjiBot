export interface CurrencyConvertResult {
  amount: number;
  from: string;
  to: string;
  converted: number;
  rate: number;
  source: string;
  date: string;
}

export interface NewsArticle {
  title: string;
  link: string;
  pubDate: string;
}

export interface NewsFeedResult {
  source: string;
  category: string;
  articles: NewsArticle[];
}

export interface EnglishDictResult {
  word: string;
  phonetic: string;
  meanings: {
    partOfSpeech: string;
    definition: string;
    example?: string;
    synonyms: string[];
  }[];
}

export interface AgeResult {
  years: number;
  months: number;
  days: number;
  totalDaysLived: number;
  birthWeekday: string;
  daysUntilNextBirthday: number;
}

export interface BmiResult {
  bmi: number;
  category: string;
  idealMinKg: number;
  idealMaxKg: number;
}

export interface ColorPreviewResult {
  hex: string;
  r: number;
  g: number;
  b: number;
  h: number;
  s: number;
  l: number;
  pngBuffer: Buffer;
}

export const NEWS_RSS_MAP: Record<string, { label: string; url: string }> = {
  nasional: { label: "Nasional", url: "https://www.cnnindonesia.com/nasional/rss" },
  ekonomi: { label: "Ekonomi", url: "https://www.cnnindonesia.com/ekonomi/rss" },
  teknologi: { label: "Teknologi", url: "https://www.cnnindonesia.com/teknologi/rss" },
  olahraga: { label: "Olahraga", url: "https://www.cnnindonesia.com/olahraga/rss" },
  hiburan: { label: "Hiburan", url: "https://www.cnnindonesia.com/hiburan/rss" },
  internasional: { label: "Internasional", url: "https://www.cnnindonesia.com/internasional/rss" },
  antara: { label: "Terkini (Antara)", url: "https://www.antaranews.com/rss/terkini.xml" },
};

export const WORLD_CLOCK_ZONES: readonly { key: string; label: string; tz: string }[] = [
  { key: "jakarta", label: "Jakarta (WIB)", tz: "Asia/Jakarta" },
  { key: "makassar", label: "Makassar / Bali (WITA)", tz: "Asia/Makassar" },
  { key: "jayapura", label: "Jayapura (WIT)", tz: "Asia/Jayapura" },
  { key: "singapura", label: "Singapura", tz: "Asia/Singapore" },
  { key: "tokyo", label: "Tokyo", tz: "Asia/Tokyo" },
  { key: "seoul", label: "Seoul", tz: "Asia/Seoul" },
  { key: "mekkah", label: "Mekkah / Riyadh", tz: "Asia/Riyadh" },
  { key: "london", label: "London", tz: "Europe/London" },
  { key: "newyork", label: "New York", tz: "America/New_York" },
  { key: "sydney", label: "Sydney", tz: "Australia/Sydney" },
];

export const MORSE_ENCODE: Record<string, string> = {
  A: ".-", B: "-...", C: "-.-.", D: "-..", E: ".", F: "..-.", G: "--.", H: "....", I: "..",
  J: ".---", K: "-.-", L: ".-..", M: "--", N: "-.", O: "---", P: ".--.", Q: "--.-", R: ".-.",
  S: "...", T: "-", U: "..-", V: "...-", W: ".--", X: "-..-", Y: "-.--", Z: "--..",
  "0": "-----", "1": ".----", "2": "..---", "3": "...--", "4": "....-",
  "5": ".....", "6": "-....", "7": "--...", "8": "---..", "9": "----.",
};

export const MORSE_DECODE: Record<string, string> = Object.fromEntries(
  Object.entries(MORSE_ENCODE).map(([ch, code]) => [code, ch]),
);

export const LENGTH_TO_METER: Record<string, number> = {
  mm: 0.001, cm: 0.01, m: 1, km: 1000, inch: 0.0254, in: 0.0254,
  ft: 0.3048, yd: 0.9144, mile: 1609.344, mi: 1609.344,
};

export const WEIGHT_TO_GRAM: Record<string, number> = {
  mg: 0.001, g: 1, gr: 1, kg: 1000, ton: 1_000_000,
  oz: 28.349523125, lb: 453.59237, lbs: 453.59237,
};

export const DATA_TO_BYTE: Record<string, number> = {
  b: 1, byte: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3, tb: 1024 ** 4,
};

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseRssItems(xml: string, limit = 7): NewsArticle[] {
  const items: NewsArticle[] = [];
  const itemRegex = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null = itemRegex.exec(xml);
  while (match && items.length < limit) {
    const block = match[1] ?? "";
    const title = decodeHtmlEntities(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(block)?.[1] ?? "");
    const link = decodeHtmlEntities(/<link[^>]*>([\s\S]*?)<\/link>/i.exec(block)?.[1] ?? "");
    const pubDate = decodeHtmlEntities(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i.exec(block)?.[1] ?? "");
    if (title.length > 0) items.push({ title, link, pubDate });
    match = itemRegex.exec(xml);
  }
  return items;
}

export function parseDateDmy(raw: string): Date | null {
  const m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(raw.trim());
  if (!m) return null;
  const day = Number.parseInt(m[1] ?? "0", 10);
  const month = Number.parseInt(m[2] ?? "0", 10);
  const year = Number.parseInt(m[3] ?? "0", 10);
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(Date.UTC(year, month - 1, day, 5, 0, 0));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return d;
}
