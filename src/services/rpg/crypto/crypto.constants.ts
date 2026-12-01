export const CRYPTO_MIN_REFRESH_MS = 12 * 60 * 1000;

export const CRYPTO_MAX_REFRESH_MS = 20 * 60 * 1000;

export const MAX_CRYPTO_UNITS_PER_TX = 1_000;
export const MAX_CRYPTO_UNITS_PER_COIN = 5_000;
export const CRYPTO_DAILY_BUY_LIMIT = 1_500;
export const CRYPTO_ORDER_COOLDOWN_MS = 5 * 60 * 1000;

export const MAX_CRYPTO_PORTFOLIO_VALUE = 1_000_000_000n;

// Maks Rp 1 Miliar posisi kripto
export const CRYPTO_SELL_XP_COOLDOWN_MS = 10 * 60 * 1000;

export const CRYPTO_XP_MIN_GROSS = 500_000n;

export interface CryptoCoinSpec {
  symbol: string;
  name: string;
  basePrice: bigint;
  volatility: number;
  seedOffset: number;
}

export const CRYPTO_COINS: readonly CryptoCoinSpec[] = [
  { symbol: "BTC", name: "Bitcoin", basePrice: 12_000_000n, volatility: 0.25, seedOffset: 101 },
  { symbol: "ETH", name: "Ethereum", basePrice: 4_500_000n, volatility: 0.28, seedOffset: 211 },
  { symbol: "SOL", name: "Solana", basePrice: 1_500_000n, volatility: 0.35, seedOffset: 307 },
  { symbol: "DOGE", name: "Dogecoin", basePrice: 150_000n, volatility: 0.45, seedOffset: 409 },
  { symbol: "MINJI", name: "MinjiCoin", basePrice: 800_000n, volatility: 0.48, seedOffset: 503 },
] as const;
