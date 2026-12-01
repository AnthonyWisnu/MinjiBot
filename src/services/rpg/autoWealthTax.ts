export { AUTO_WEALTH_TAX_THRESHOLD, AUTO_WEALTH_TAX_TIER1_MAX, AUTO_WEALTH_TAX_TIER2_MAX, AUTO_WEALTH_TAX_TIER1_BPS, AUTO_WEALTH_TAX_TIER2_BPS, AUTO_WEALTH_TAX_TIER3_BPS, AUTO_WEALTH_TAX_DAILY_CAP } from "./economy/wealthTax.policy";
export type { AutoWealthTaxTx, AutoWealthTaxTxRepo, AutoWealthTaxOutcome } from "./economy/wealthTax.types";
export { resolveAutoWealthTaxBps, computeAutoWealthTax } from "./economy/wealthTax.formula";
export { creditTreasuryInTx, settlePendingWealthTaxFromInflowInTx } from "./economy/wealthTax.settlement";
export { applyDailyAutoWealthTaxInTx } from "./economy/wealthTax.service";
