import { AppUserError } from "../../../errors/appUserError";
import type { BoundedTtlCache } from "../../../utils/ttlCache";
import {
  type CurrencyConvertResult,
  type EnglishDictResult,
  NEWS_RSS_MAP,
  type NewsFeedResult,
  parseRssItems,
} from "./dailyUtility.types";

const USER_AGENT =
  "MinjiBot/2.0 (https://github.com/AnthonyWisnu/MinjiBot; non-commercial WhatsApp bot)";
const FETCH_TIMEOUT_MS = 10_000;

async function fetchWithTimeout(
  fetchFn: typeof fetch,
  url: string,
  accept = "application/json",
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, FETCH_TIMEOUT_MS);
  try {
    return await fetchFn(url, {
      headers: { Accept: accept, "User-Agent": USER_AGENT },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function convertCurrencyOnline(
  fetchFn: typeof fetch,
  rateCache: BoundedTtlCache<Record<string, number>>,
  amount: number,
  rawFrom: string,
  rawTo: string,
): Promise<CurrencyConvertResult> {
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e12) {
    throw new AppUserError("Nominal kurs harus angka positif yang valid.");
  }
  const from = rawFrom.trim().toUpperCase();
  const to = rawTo.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to)) {
    throw new AppUserError(
      "Kode mata uang harus 3 huruf (contoh: USD, IDR, EUR, JPY, SGD, MYR, SAR).",
    );
  }
  if (from === to) {
    return {
      amount,
      from,
      to,
      converted: amount,
      rate: 1,
      source: "Kurs Tetap",
      date: new Date().toISOString().slice(0, 10),
    };
  }

  const cachedRates = rateCache.get(from);
  if (cachedRates && typeof cachedRates[to] === "number") {
    const rate = cachedRates[to];
    return {
      amount,
      from,
      to,
      converted: amount * rate,
      rate,
      source: "Kurs Global",
      date: new Date().toISOString().slice(0, 10),
    };
  }

  try {
    const res = await fetchWithTimeout(
      fetchFn,
      `https://api.frankfurter.app/latest?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    );
    if (res.ok) {
      const data = (await res.json()) as { date?: string; rates?: Record<string, number> };
      const rate = data.rates?.[to];
      if (typeof rate === "number" && Number.isFinite(rate)) {
        return {
          amount,
          from,
          to,
          converted: amount * rate,
          rate,
          source: "Kurs Global",
          date: data.date ?? new Date().toISOString().slice(0, 10),
        };
      }
    }
  } catch {
    // fallback
  }

  try {
    const res = await fetchWithTimeout(
      fetchFn,
      `https://open.er-api.com/v6/latest/${encodeURIComponent(from)}`,
    );
    if (!res.ok) throw new AppUserError(`Gagal mengambil kurs untuk ${from} ke ${to}.`);
    const data = (await res.json()) as {
      time_last_update_utc?: string;
      rates?: Record<string, number>;
    };
    if (data.rates) rateCache.set(from, data.rates);
    const rate = data.rates?.[to];
    if (typeof rate !== "number" || !Number.isFinite(rate))
      throw new AppUserError(`Kode mata uang "${to}" tidak ditemukan.`);
    const parsedDate = data.time_last_update_utc ? Date.parse(data.time_last_update_utc) : Number.NaN;
    const cleanDate = Number.isFinite(parsedDate)
      ? new Date(parsedDate).toISOString().slice(0, 10)
      : new Date().toISOString().slice(0, 10);
    return {
      amount,
      from,
      to,
      converted: amount * rate,
      rate,
      source: "Kurs Global",
      date: cleanDate,
    };
  } catch (error: unknown) {
    if (error instanceof AppUserError) throw error;
    throw new AppUserError("Layanan kurs mata uang sedang sibuk. Coba lagi sebentar ya.");
  }
}

export async function fetchNewsFeed(
  fetchFn: typeof fetch,
  newsCache: BoundedTtlCache<NewsFeedResult>,
  rawCategory?: string,
): Promise<NewsFeedResult> {
  const key = (rawCategory ?? "nasional").trim().toLowerCase();
  const selected = Object.hasOwn(NEWS_RSS_MAP, key) ? NEWS_RSS_MAP[key] : undefined;
  if (!selected) {
    throw new AppUserError(
      `Kategori berita "${key}" tidak tersedia.\nPilihan: ${Object.keys(NEWS_RSS_MAP).join(", ")}`,
    );
  }

  const cached = newsCache.get(key);
  if (cached) return cached;

  try {
    const res = await fetchWithTimeout(fetchFn, selected.url, "application/rss+xml, text/xml");
    if (!res.ok) throw new Error(`HTTP ${String(res.status)}`);
    const articles = parseRssItems(await res.text(), 7);
    if (articles.length > 0) {
      const result: NewsFeedResult = {
        source: key === "antara" ? "Antara News" : "CNN Indonesia",
        category: selected.label,
        articles,
      };
      newsCache.set(key, result);
      return result;
    }
  } catch {
    // Fallback to Antara
  }

  try {
    const res = await fetchWithTimeout(
      fetchFn,
      "https://www.antaranews.com/rss/terkini.xml",
      "application/rss+xml, text/xml",
    );
    if (!res.ok) throw new AppUserError("Gagal mengambil berita terkini saat ini.");
    const articles = parseRssItems(await res.text(), 7);
    if (articles.length === 0) throw new AppUserError("Berita belum tersedia saat ini.");
    const result: NewsFeedResult = { source: "Antara News", category: "Terkini", articles };
    newsCache.set(key, result);
    return result;
  } catch (error: unknown) {
    if (error instanceof AppUserError) throw error;
    throw new AppUserError("Layanan berita sedang sibuk. Coba lagi beberapa saat ya.");
  }
}

export async function lookupEnglishDictionary(
  fetchFn: typeof fetch,
  dictCache: BoundedTtlCache<EnglishDictResult>,
  rawWord: string,
): Promise<EnglishDictResult> {
  const word = rawWord.trim().toLowerCase();
  if (!/^[a-z-]{1,40}$/.test(word)) {
    throw new AppUserError(
      "Masukkan satu kata Bahasa Inggris yang valid. Contoh: .kamusen serendipity",
    );
  }
  const cached = dictCache.get(word);
  if (cached) return cached;

  try {
    const res = await fetchWithTimeout(
      fetchFn,
      `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`,
    );
    if (res.status === 404)
      throw new AppUserError(`Kata "${word}" tidak ditemukan di kamus Bahasa Inggris.`);
    if (!res.ok) throw new AppUserError("Gagal menghubungi layanan kamus Bahasa Inggris.");

    const payload = (await res.json()) as {
      word?: string;
      phonetic?: string;
      phonetics?: { text?: string }[];
      meanings?: {
        partOfSpeech?: string;
        synonyms?: string[];
        definitions?: { definition?: string; example?: string }[];
      }[];
    }[];
    const entry = payload[0];
    if (!entry) throw new AppUserError(`Definisi untuk "${word}" tidak ditemukan.`);

    const result: EnglishDictResult = {
      word: entry.word ?? word,
      phonetic:
        entry.phonetic ?? entry.phonetics?.find((p) => p.text && p.text.length > 0)?.text ?? "-",
      meanings: (entry.meanings ?? []).slice(0, 3).map((m) => ({
        partOfSpeech: m.partOfSpeech ?? "word",
        definition: m.definitions?.[0]?.definition ?? "-",
        example: m.definitions?.[0]?.example,
        synonyms: (m.synonyms ?? []).slice(0, 5),
      })),
    };
    dictCache.set(word, result);
    return result;
  } catch (error: unknown) {
    if (error instanceof AppUserError) throw error;
    throw new AppUserError("Koneksi kamus Bahasa Inggris sedang sibuk. Coba lagi ya.");
  }
}
