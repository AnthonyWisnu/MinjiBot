import { DailySpin } from "./casino/dailySpin";

export { CASINO_MIN_BET, CASINO_MAX_BET, CASINO_DEFAULT_BET, RUSSIAN_SURVIVE_REWARD, RUSSIAN_HIT_PENALTY, RUSSIAN_UGD_MS } from "./casino/casino.constants";
export type { SuitChoice, BlackjackCard, BlackjackSession, HiLowSession, SuitChallenge } from "./casino/casino.types";
export { computeBlackjackTotal, formatCard, formatHand, evaluateSuitWinner, computeHiLowProfitPercent } from "./casino/casinoRules";

export class CasinoPackService extends DailySpin {}

export const casinoPackService = new CasinoPackService();
