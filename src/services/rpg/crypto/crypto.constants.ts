export const CRYPTO_MICRO_UNITS = 100_000_000n;
export const CRYPTO_MICRO_DECIMALS = 8;
export const CRYPTO_PRICE_MICRO_SCALE = 1_000_000n;

export const CRYPTO_LIVE_CACHE_TTL_MS = 15_000;
export const CRYPTO_LIVE_STALE_TRADE_MAX_MS = 30_000;
export const CRYPTO_LIVE_STALE_VIEW_MAX_MS = 30 * 60 * 1000;

export const CRYPTO_ORDER_COOLDOWN_MS = 20_000;
export const CRYPTO_HOLD_LOCK_MS = 0;

export const CRYPTO_FLAT_FEE_BPS = 100n; // 1% beli dan 1% jual flat (0,5% bursa burn + 0,5% pajak Kas Negara)
export const CRYPTO_TREASURY_TAX_BPS = 50n; // 0,5% masuk Kas Negara
export const MIN_CRYPTO_ORDER_IDR = 100_000n; // Rp 100.000
export const MAX_CRYPTO_PORTFOLIO_VALUE = 1_000_000_000n; // Rp 1.000.000.000

export const CRYPTO_SELL_XP_COOLDOWN_MS = 10 * 60 * 1000;
export const CRYPTO_XP_MIN_GROSS = 500_000n;

export interface CryptoCoinSpec {
  symbol: string;
  name: string;
  indodaxPair: string;
  coingeckoId: string;
  referencePriceMicroIdr: bigint;
}

export const CRYPTO_COINS: readonly CryptoCoinSpec[] = [
  {
    symbol: "BTC",
    name: "Bitcoin",
    indodaxPair: "btc_idr",
    coingeckoId: "bitcoin",
    referencePriceMicroIdr: 860_000_000_000_000n,
  },
  {
    symbol: "ETH",
    name: "Ethereum",
    indodaxPair: "eth_idr",
    coingeckoId: "ethereum",
    referencePriceMicroIdr: 26_500_000_000_000n,
  },
  {
    symbol: "SOL",
    name: "Solana",
    indodaxPair: "sol_idr",
    coingeckoId: "solana",
    referencePriceMicroIdr: 1_130_000_000_000n,
  },
  {
    symbol: "BNB",
    name: "BNB",
    indodaxPair: "bnb_idr",
    coingeckoId: "binancecoin",
    referencePriceMicroIdr: 8_500_000_000_000n,
  },
  {
    symbol: "XRP",
    name: "XRP",
    indodaxPair: "xrp_idr",
    coingeckoId: "ripple",
    referencePriceMicroIdr: 14_300_000_000n,
  },
  {
    symbol: "DOGE",
    name: "Dogecoin",
    indodaxPair: "doge_idr",
    coingeckoId: "dogecoin",
    referencePriceMicroIdr: 912_000_000n,
  },
  {
    symbol: "ADA",
    name: "Cardano",
    indodaxPair: "ada_idr",
    coingeckoId: "cardano",
    referencePriceMicroIdr: 2_400_000_000n,
  },
  {
    symbol: "TON",
    name: "Toncoin",
    indodaxPair: "ton_idr",
    coingeckoId: "the-open-network",
    referencePriceMicroIdr: 14_500_000_000n,
  },
  {
    symbol: "PEPE",
    name: "Pepe",
    indodaxPair: "pepe_idr",
    coingeckoId: "pepe",
    referencePriceMicroIdr: 65_000n,
  },
  {
    symbol: "USDT",
    name: "Tether",
    indodaxPair: "usdt_idr",
    coingeckoId: "tether",
    referencePriceMicroIdr: 18_550_000_000n,
  },
] as const;

export const CRYPTO_COIN_MAP = new Map<string, CryptoCoinSpec>(
  CRYPTO_COINS.map((coin) => [coin.symbol, coin]),
);
