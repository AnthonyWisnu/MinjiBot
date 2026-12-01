import {
  AUTO_WEALTH_TAX_THRESHOLD,
  AUTO_WEALTH_TAX_TIER1_MAX,
  AUTO_WEALTH_TAX_TIER2_MAX,
  AUTO_WEALTH_TAX_TIER1_BPS,
  AUTO_WEALTH_TAX_TIER2_BPS,
  AUTO_WEALTH_TAX_TIER3_BPS,
  AUTO_WEALTH_TAX_DAILY_CAP,
} from "./wealthTax.policy";

/**
 * Tarif bracket teratas Net Worth (0,35%, 0,75%, atau 1,35%).
 */
export function resolveAutoWealthTaxBps(netWorth: bigint): bigint {
  if (netWorth <= AUTO_WEALTH_TAX_THRESHOLD) {
    return 0n;
  }
  if (netWorth <= AUTO_WEALTH_TAX_TIER1_MAX) {
    return AUTO_WEALTH_TAX_TIER1_BPS;
  }
  if (netWorth <= AUTO_WEALTH_TAX_TIER2_MAX) {
    return AUTO_WEALTH_TAX_TIER2_BPS;
  }
  return AUTO_WEALTH_TAX_TIER3_BPS;
}

/**
 * Menghitung pajak kekayaan marginal progresif (200-400 Jt: 0,35%, 400-650 Jt: 0,75%,
 * > 650 Jt: 1,35% per hari WIB, cap Rp 30 Juta/hari).
 */
export function computeAutoWealthTax(netWorth: bigint): bigint {
  if (netWorth <= AUTO_WEALTH_TAX_THRESHOLD) {
    return 0n;
  }
  const tier1Upper = netWorth < AUTO_WEALTH_TAX_TIER1_MAX ? netWorth : AUTO_WEALTH_TAX_TIER1_MAX;
  const tier1Slice = tier1Upper - AUTO_WEALTH_TAX_THRESHOLD;
  const tier2Slice =
    netWorth > AUTO_WEALTH_TAX_TIER1_MAX
      ? (netWorth < AUTO_WEALTH_TAX_TIER2_MAX ? netWorth : AUTO_WEALTH_TAX_TIER2_MAX) -
        AUTO_WEALTH_TAX_TIER1_MAX
      : 0n;
  const tier3Slice = netWorth > AUTO_WEALTH_TAX_TIER2_MAX ? netWorth - AUTO_WEALTH_TAX_TIER2_MAX : 0n;

  const rawTax =
    (tier1Slice * AUTO_WEALTH_TAX_TIER1_BPS) / 10_000n +
    (tier2Slice * AUTO_WEALTH_TAX_TIER2_BPS) / 10_000n +
    (tier3Slice * AUTO_WEALTH_TAX_TIER3_BPS) / 10_000n;
  return rawTax > AUTO_WEALTH_TAX_DAILY_CAP ? AUTO_WEALTH_TAX_DAILY_CAP : rawTax;
}
