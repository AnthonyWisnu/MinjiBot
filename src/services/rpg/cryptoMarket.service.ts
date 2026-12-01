import { CryptoPortfolio } from "./crypto/cryptoPortfolio";

export {
  MAX_CRYPTO_UNITS_PER_TX,
  MAX_CRYPTO_UNITS_PER_COIN,
  CRYPTO_DAILY_BUY_LIMIT,
  MAX_CRYPTO_PORTFOLIO_VALUE,
  CRYPTO_COINS,
} from "./crypto/crypto.constants";
export type { CryptoCoinSpec } from "./crypto/crypto.constants";
export type { CryptoQuote, CryptoMarketOverview, CryptoTradeResult, CryptoPortfolioItem, CryptoPortfolioSummary } from "./crypto/crypto.types";
export { getCryptoMarketOverviewAt, computeCryptoPriceMapAt } from "./crypto/cryptoQuotes";

export class CryptoMarketService extends CryptoPortfolio {}

export const cryptoMarketService = new CryptoMarketService();
