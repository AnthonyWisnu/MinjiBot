import { CryptoPortfolio } from "./crypto/cryptoPortfolio";

export {
  CRYPTO_COINS,
  CRYPTO_FLAT_FEE_BPS,
  CRYPTO_HOLD_LOCK_MS,
  CRYPTO_LIVE_CACHE_TTL_MS,
  CRYPTO_MICRO_UNITS,
  CRYPTO_ORDER_COOLDOWN_MS,
  MAX_CRYPTO_PORTFOLIO_VALUE,
  MIN_CRYPTO_ORDER_IDR,
} from "./crypto/crypto.constants";
export type { CryptoCoinSpec } from "./crypto/crypto.constants";
export type {
  CryptoMarketOverview,
  CryptoPortfolioItem,
  CryptoPortfolioSummary,
  CryptoPriceSource,
  CryptoQuote,
  CryptoTradeResult,
} from "./crypto/crypto.types";
export {
  computeCryptoMicroPriceMapAt,
  computeCryptoPriceMapAt,
  getCryptoMarketOverviewAt,
} from "./crypto/cryptoQuotes";
export {
  getLiveCryptoMarketOverview,
  resetCryptoLiveFeedForTests,
  seedCryptoMarketSnapshotForTests,
  setCryptoLiveFetcherForTests,
} from "./crypto/cryptoLiveFeed";
export {
  computeMicroUnitsValueIdr,
  formatCryptoPriceIdr,
  formatCryptoUnits,
  parseCryptoAmountInput,
  parseDecimalToMicroUnits,
} from "./crypto/cryptoUnits.helper";
export { getCryptoHoldingMicroUnits } from "./crypto/cryptoFifo.helper";

export class CryptoMarketService extends CryptoPortfolio {}

export const cryptoMarketService = new CryptoMarketService();
