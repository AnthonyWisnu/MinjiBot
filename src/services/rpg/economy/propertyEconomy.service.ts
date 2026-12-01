import { PROPERTY_MAP, PROPERTY_MAX_ACCUMULATION_HOURS } from "../rpgExpansionCatalog";
import type { MemberRpgState } from "../rpgState";
import { MS_PER_HOUR } from "../expansion/expansion.constants";

export function computeHourlyPropertyIncome(properties: Record<string, number>): {
  totalOwned: number;
  hourlyIncome: bigint;
  resaleAssetValue: bigint;
} {
  let totalOwned = 0;
  let hourlyIncome = 0n;
  let resaleAssetValue = 0n;
  for (const [id, qty] of Object.entries(properties)) {
    const spec = PROPERTY_MAP.get(id);
    if (!spec || qty <= 0) continue;
    totalOwned += qty;
    hourlyIncome += spec.incomePerHour * BigInt(qty);
    resaleAssetValue += spec.price * BigInt(qty);
  }
  return { totalOwned, hourlyIncome, resaleAssetValue };
}

export function computePendingPropertyIncome(
  state: MemberRpgState,
  nowMs: number,
): { pendingMoney: bigint; operationalTax: bigint; elapsedMs: number; totalOwned: number; hourlyIncome: bigint } {
  const { totalOwned, hourlyIncome } = computeHourlyPropertyIncome(state.properties);
  if (totalOwned === 0 || hourlyIncome <= 0n || state.lastPropertyHarvestAt <= 0) {
    return { pendingMoney: 0n, operationalTax: 0n, elapsedMs: 0, totalOwned, hourlyIncome };
  }
  const rawElapsed = Math.max(0, nowMs - state.lastPropertyHarvestAt);
  const cappedElapsed = Math.min(rawElapsed, PROPERTY_MAX_ACCUMULATION_HOURS * MS_PER_HOUR);
  const pendingMoney = (hourlyIncome * BigInt(cappedElapsed)) / BigInt(MS_PER_HOUR);
  let operationalTax = 0n;
  for (const [id, quantity] of Object.entries(state.properties)) {
    const spec = PROPERTY_MAP.get(id);
    if (!spec || quantity <= 0) continue;
    const income = (spec.incomePerHour * BigInt(quantity) * BigInt(cappedElapsed)) / BigInt(MS_PER_HOUR);
    operationalTax += (income * BigInt(spec.upkeepPercent)) / 100n;
  }
  return { pendingMoney, operationalTax, elapsedMs: cappedElapsed, totalOwned, hourlyIncome };
}
