import { AppUserError } from "../../../errors/appUserError";
import { logger } from "../../../config/logger";
import {
  CRYPTO_COINS,
  CRYPTO_LIVE_CACHE_TTL_MS,
  CRYPTO_LIVE_STALE_TRADE_MAX_MS,
  CRYPTO_LIVE_STALE_VIEW_MAX_MS,
  CRYPTO_PRICE_MICRO_SCALE,
  type CryptoCoinSpec,
} from "./crypto.constants";
import {
  CRYPTO_FEE_PERCENT_DISPLAY,
  type CryptoMarketOverview,
  type CryptoPriceSource,
  type CryptoQuote,
} from "./crypto.types";
import { parseIdrPriceToMicro } from "./cryptoUnits.helper";

const INDODAX_SUMMARIES_URL = "https://indodax.com/api/summaries";
const COINGECKO_SIMPLE_PRICE_URL = "https://api.coingecko.com/api/v3/simple/price";
const FETCH_TIMEOUT_MS = 6_000;
const USER_AGENT =
  "MinjiBot/3.0 (https://github.com/AnthonyWisnu/MinjiBot; non-commercial WhatsApp bot)";

export type CryptoFetchFn = typeof fetch;

interface CachedSnapshot {
  overview: CryptoMarketOverview;
  fetchedAtMs: number;
}

let cachedLiveSnapshot: CachedSnapshot | null = null;
let lastKnownGoodSnapshot: CachedSnapshot | null = null;
let testCustomFetchFn: CryptoFetchFn | null = null;
let inFlightFetch: Promise<CryptoMarketOverview> | null = null;

function microIdrToRoundedIdr(priceMicroIdr: bigint): bigint {
  const rounded = (priceMicroIdr + CRYPTO_PRICE_MICRO_SCALE / 2n) / CRYPTO_PRICE_MICRO_SCALE;
  return rounded > 0n ? rounded : 1n;
}

export function buildQuoteFromMicroIdr(
  spec: CryptoCoinSpec,
  priceMicroIdr: bigint,
  previousPriceMicroIdr: bigint,
  changePercentOverride?: number,
  spread?: { askPriceMicroIdr?: bigint; bidPriceMicroIdr?: bigint },
): CryptoQuote {
  const safePrev = previousPriceMicroIdr > 0n ? previousPriceMicroIdr : priceMicroIdr;
  const computedChange =
    changePercentOverride !== undefined && Number.isFinite(changePercentOverride)
      ? Math.round(changePercentOverride * 100) / 100
      : safePrev > 0n
        ? Number(((priceMicroIdr - safePrev) * 10_000n) / safePrev) / 100
        : 0;

  return {
    symbol: spec.symbol,
    name: spec.name,
    price: microIdrToRoundedIdr(priceMicroIdr),
    priceMicroIdr,
    ...(spread?.askPriceMicroIdr && spread.askPriceMicroIdr > 0n
      ? { askPriceMicroIdr: spread.askPriceMicroIdr }
      : {}),
    ...(spread?.bidPriceMicroIdr && spread.bidPriceMicroIdr > 0n
      ? { bidPriceMicroIdr: spread.bidPriceMicroIdr }
      : {}),
    previousPrice: microIdrToRoundedIdr(safePrev),
    previousPriceMicroIdr: safePrev,
    changePercent: computedChange,
    shocked: null,
  };
}

export function buildReferenceOverview(nowMs: number): CryptoMarketOverview {
  return {
    quotes: CRYPTO_COINS.map((spec) =>
      buildQuoteFromMicroIdr(spec, spec.referencePriceMicroIdr, spec.referencePriceMicroIdr, 0),
    ),
    nextRefreshMs: CRYPTO_LIVE_CACHE_TTL_MS,
    source: "reference",
    fetchedAtMs: nowMs,
    buyFeePercent: CRYPTO_FEE_PERCENT_DISPLAY,
    sellTaxPercent: CRYPTO_FEE_PERCENT_DISPLAY,
  };
}

async function fetchJsonWithTimeout(fetchFn: CryptoFetchFn, url: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, FETCH_TIMEOUT_MS);

  try {
    const response = await fetchFn(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": USER_AGENT,
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`HTTP ${String(response.status)} saat mengambil harga kripto (${url})`);
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFromIndodax(
  fetchFn: CryptoFetchFn,
  nowMs: number,
): Promise<CryptoMarketOverview> {
  const raw = (await fetchJsonWithTimeout(fetchFn, INDODAX_SUMMARIES_URL)) as
    | {
        tickers?: Record<
          string,
          { last?: string | number; buy?: string | number; sell?: string | number } | undefined
        >;
        prices_24h?: Record<string, string | number | undefined>;
      }
    | null
    | undefined;

  if (!raw || typeof raw !== "object" || !raw.tickers) {
    throw new Error("Respons Indodax tidak memuat tickers");
  }

  const quotes: CryptoQuote[] = [];
  for (const spec of CRYPTO_COINS) {
    const ticker = raw.tickers[spec.indodaxPair];
    const lastMicro = ticker?.last !== undefined ? parseIdrPriceToMicro(ticker.last) : null;
    if (!lastMicro) {
      throw new Error(`Harga Indodax untuk ${spec.symbol} (${spec.indodaxPair}) tidak tersedia`);
    }

    const bidMicro = ticker?.buy !== undefined ? parseIdrPriceToMicro(ticker.buy) : null;
    const askMicro = ticker?.sell !== undefined ? parseIdrPriceToMicro(ticker.sell) : null;
    const hasValidSpread = Boolean(bidMicro && askMicro && askMicro >= bidMicro);

    const h24Key = spec.indodaxPair.replace("_", "");
    const rawH24 = raw.prices_24h?.[h24Key];
    const h24Micro = rawH24 !== undefined ? parseIdrPriceToMicro(rawH24) : null;
    quotes.push(
      buildQuoteFromMicroIdr(
        spec,
        lastMicro,
        h24Micro ?? lastMicro,
        undefined,
        hasValidSpread && askMicro && bidMicro
          ? { askPriceMicroIdr: askMicro, bidPriceMicroIdr: bidMicro }
          : undefined,
      ),
    );
  }

  return {
    quotes,
    nextRefreshMs: CRYPTO_LIVE_CACHE_TTL_MS,
    source: "indodax",
    fetchedAtMs: nowMs,
    buyFeePercent: CRYPTO_FEE_PERCENT_DISPLAY,
    sellTaxPercent: CRYPTO_FEE_PERCENT_DISPLAY,
  };
}

async function fetchFromCoinGecko(
  fetchFn: CryptoFetchFn,
  nowMs: number,
): Promise<CryptoMarketOverview> {
  const ids = CRYPTO_COINS.map((c) => c.coingeckoId).join(",");
  const url = `${COINGECKO_SIMPLE_PRICE_URL}?ids=${encodeURIComponent(ids)}&vs_currencies=idr&include_24hr_change=true`;
  const raw = (await fetchJsonWithTimeout(fetchFn, url)) as Record<
    string,
    { idr?: number; idr_24h_change?: number } | undefined
  >;

  const quotes: CryptoQuote[] = [];
  for (const spec of CRYPTO_COINS) {
    const entry = raw[spec.coingeckoId];
    const lastMicro = entry?.idr !== undefined ? parseIdrPriceToMicro(entry.idr) : null;
    if (!lastMicro) {
      throw new Error(`Harga CoinGecko untuk ${spec.symbol} (${spec.coingeckoId}) tidak tersedia`);
    }
    const changePct = typeof entry?.idr_24h_change === "number" ? entry.idr_24h_change : 0;
    const prevMicro =
      changePct !== -100 && Number.isFinite(changePct)
        ? BigInt(Math.max(1, Math.round(Number(lastMicro) / (1 + changePct / 100))))
        : lastMicro;
    quotes.push(buildQuoteFromMicroIdr(spec, lastMicro, prevMicro, changePct));
  }

  return {
    quotes,
    nextRefreshMs: CRYPTO_LIVE_CACHE_TTL_MS,
    source: "coingecko",
    fetchedAtMs: nowMs,
    buyFeePercent: CRYPTO_FEE_PERCENT_DISPLAY,
    sellTaxPercent: CRYPTO_FEE_PERCENT_DISPLAY,
  };
}

/** Memperbarui dan mengambil snapshot harga kripto real-time dari exchange (Indodax -> CoinGecko). */
export async function getLiveCryptoMarketOverview(
  options: {
    now?: Date;
    forTrade?: boolean;
    fetchFn?: CryptoFetchFn;
  } = {},
): Promise<CryptoMarketOverview> {
  const nowMs = (options.now ?? new Date()).getTime();
  const activeFetchFn =
    options.fetchFn ?? testCustomFetchFn ?? (process.env.NODE_ENV === "test" ? null : fetch);

  if (
    cachedLiveSnapshot &&
    nowMs - cachedLiveSnapshot.fetchedAtMs >= 0 &&
    nowMs - cachedLiveSnapshot.fetchedAtMs < CRYPTO_LIVE_CACHE_TTL_MS
  ) {
    const age = nowMs - cachedLiveSnapshot.fetchedAtMs;
    return {
      ...cachedLiveSnapshot.overview,
      nextRefreshMs: Math.max(0, CRYPTO_LIVE_CACHE_TTL_MS - age),
    };
  }

  if (!activeFetchFn) {
    if (lastKnownGoodSnapshot) {
      return { ...lastKnownGoodSnapshot.overview, source: "cache" };
    }
    return buildReferenceOverview(nowMs);
  }

  const runLiveFetch = async (): Promise<CryptoMarketOverview> => {
    try {
      const overview = await fetchFromIndodax(activeFetchFn, nowMs);
      cachedLiveSnapshot = { overview, fetchedAtMs: nowMs };
      lastKnownGoodSnapshot = { overview, fetchedAtMs: nowMs };
      return overview;
    } catch (indodaxErr: unknown) {
      logger.warn(
        { err: indodaxErr },
        "Gagal mengambil harga kripto Indodax, fallback ke CoinGecko",
      );
    }

    try {
      const overview = await fetchFromCoinGecko(activeFetchFn, nowMs);
      cachedLiveSnapshot = { overview, fetchedAtMs: nowMs };
      lastKnownGoodSnapshot = { overview, fetchedAtMs: nowMs };
      return overview;
    } catch (cgErr: unknown) {
      logger.warn({ err: cgErr }, "Gagal mengambil harga kripto CoinGecko");
    }

    const maxStaleMs = options.forTrade
      ? CRYPTO_LIVE_STALE_TRADE_MAX_MS
      : CRYPTO_LIVE_STALE_VIEW_MAX_MS;
    if (lastKnownGoodSnapshot && nowMs - lastKnownGoodSnapshot.fetchedAtMs <= maxStaleMs) {
      return {
        ...lastKnownGoodSnapshot.overview,
        source: "cache" as CryptoPriceSource,
        nextRefreshMs: 0,
      };
    }

    throw new AppUserError(
      "Harga kripto real-time dari exchange sedang tidak dapat diakses. Coba lagi beberapa saat ya.",
    );
  };

  if (options.fetchFn) {
    return runLiveFetch();
  }

  inFlightFetch ??= runLiveFetch().finally(() => {
    inFlightFetch = null;
  });
  return inFlightFetch;
}

/** Mengembalikan snapshot harga kripto terakhir di memori secara sinkron (untuk Net Worth & test). */
export function getCachedOrReferenceCryptoOverview(now: Date = new Date()): CryptoMarketOverview {
  const nowMs = now.getTime();
  if (lastKnownGoodSnapshot) {
    const age = Math.max(0, nowMs - lastKnownGoodSnapshot.fetchedAtMs);
    return {
      ...lastKnownGoodSnapshot.overview,
      nextRefreshMs: Math.max(0, CRYPTO_LIVE_CACHE_TTL_MS - age),
    };
  }
  return buildReferenceOverview(nowMs);
}

export function setCryptoLiveFetcherForTests(fetchFn: CryptoFetchFn | null): void {
  testCustomFetchFn = fetchFn;
}

export function seedCryptoMarketSnapshotForTests(overview: CryptoMarketOverview): void {
  cachedLiveSnapshot = { overview, fetchedAtMs: overview.fetchedAtMs };
  lastKnownGoodSnapshot = { overview, fetchedAtMs: overview.fetchedAtMs };
}

export function resetCryptoLiveFeedForTests(): void {
  cachedLiveSnapshot = null;
  lastKnownGoodSnapshot = null;
  testCustomFetchFn = null;
  inFlightFetch = null;
}
