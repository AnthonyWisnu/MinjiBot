import { ENCHANT_STURDY_REPAIR_DISCOUNT_PCT } from "./legacyEnchant.catalog";
import { type ToolType, type MemberRpgState, resolveSetResonance, computeTeamPetSynergy } from "../rpgState";
/**
 * Quote perbaikan alat terpadu: mendukung diskon Set Resonance, Team Pet Synergy,
 * serta Sturdy Plate / Unbreaking (-25% biaya uang & material).
 */
export function computeToolRepairQuote(
  toolId: ToolType,
  level: number,
  durability: number,
  state?: MemberRpgState,
): { moneyCost: bigint; materials: Record<string, number>; moneyDiscountPct: number } {
  const deficit = Math.max(0, 100 - Math.max(0, Math.min(100, Math.floor(durability))));
  if (level <= 0 || deficit === 0) {
    return { moneyCost: 0n, materials: {}, moneyDiscountPct: 0 };
  }
  const baseMoneyCost = BigInt(Math.max(10_000, level * deficit * 180));
  const baseMatQty = Math.max(1, Math.ceil(deficit / 25));
  const matId =
    toolId === "pickaxe" || toolId === "fishingrod"
      ? "kayu"
      : level >= 4
        ? "besi"
        : "batu";

  if (!state) {
    return { moneyCost: baseMoneyCost, materials: { [matId]: baseMatQty }, moneyDiscountPct: 0 };
  }

  const resonance = resolveSetResonance(state);
  const teamSynergy = computeTeamPetSynergy(state);
  const toolSturdy = state.tools[toolId].enchant?.id === "sturdy";
  const moneyDiscountPct = Math.min(
    75,
    resonance.repairDiscountPct +
      teamSynergy.repairDiscountPct +
      (toolSturdy ? ENCHANT_STURDY_REPAIR_DISCOUNT_PCT : 0),
  );
  const discountedMoney =
    moneyDiscountPct > 0
      ? (baseMoneyCost * BigInt(100 - moneyDiscountPct)) / 100n
      : baseMoneyCost;
  const matQty = toolSturdy
    ? Math.max(1, Math.floor((baseMatQty * (100 - ENCHANT_STURDY_REPAIR_DISCOUNT_PCT)) / 100))
    : baseMatQty;

  return {
    moneyCost: discountedMoney > 10_000n ? discountedMoney : 10_000n,
    materials: { [matId]: matQty },
    moneyDiscountPct,
  };
}
