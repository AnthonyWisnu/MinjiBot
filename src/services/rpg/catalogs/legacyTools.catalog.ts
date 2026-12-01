import { type ToolType, MAX_TOOL_LEVEL } from "../rpgState";
export interface ToolCraftSpec {
  id: ToolType;
  label: string;
  bonusDesc: string;
  craftCostMoney: bigint;
  craftMaterials: Record<string, number>;
  upgradeMoneyPerLevel: bigint;
  upgradeMaterials: Record<string, number>;
}

export const TOOL_SPECS: Record<ToolType, ToolCraftSpec> = {
  sword: {
    id: "sword",
    label: "Pedang",
    bonusDesc: "+Power tempur (Lv.1-50), Enchant Lv.20+ & Divine Lv.40+",
    craftCostMoney: 120_000n,
    craftMaterials: { kayu: 4, besi: 3 },
    upgradeMoneyPerLevel: 18_000n,
    upgradeMaterials: { besi: 2, emas: 1 },
  },
  armor: {
    id: "armor",
    label: "Armor Zirah",
    bonusDesc: "Kurangi damage boss hingga -58% (Lv.50+Fortress) & Enchant Divine Lv.40+",
    craftCostMoney: 150_000n,
    craftMaterials: { batu: 4, besi: 4 },
    upgradeMoneyPerLevel: 20_000n,
    upgradeMaterials: { besi: 3, emas: 1 },
  },
  pickaxe: {
    id: "pickaxe",
    label: "Pickaxe",
    bonusDesc: "+Bonus uang s/d +250% & drop emas/berlian .nambang mulai Lv.10",
    craftCostMoney: 100_000n,
    craftMaterials: { kayu: 4, batu: 4 },
    upgradeMoneyPerLevel: 15_000n,
    upgradeMaterials: { kayu: 2, besi: 2 },
  },
  fishingrod: {
    id: "fishingrod",
    label: "Pancingan",
    bonusDesc: "+Bonus uang s/d +250% & bonus ikan/bahan alam s/d Lv.50",
    craftCostMoney: 100_000n,
    craftMaterials: { kayu: 5, besi: 1 },
    upgradeMoneyPerLevel: 15_000n,
    upgradeMaterials: { kayu: 3, emas: 1 },
  },
};

/**
 * Biaya uang & material untuk upgrade 1 langkah menuju `targetLevel` (2..50).
 * Lv.1-10 terjangkau; Lv.11-50 naik terkalibrasi Season 30 hari (~233 Jt untuk Sword 1->50,
 * 60 Berlian/alat, serta 5 Batu Tempa di milestone Lv.35/40/45/50).
 */
export function getToolUpgradeRequirements(
  toolId: ToolType,
  targetLevel: number,
): { moneyCost: bigint; materials: Record<string, number> } {
  const spec = TOOL_SPECS[toolId];
  const lv = Math.max(2, Math.min(MAX_TOOL_LEVEL, Math.floor(targetLevel)));
  const materials: Record<string, number> = {};

  const matScale = Math.max(1, Math.ceil(lv / 2));
  for (const [mat, reqBase] of Object.entries(spec.upgradeMaterials)) {
    materials[mat] = reqBase * matScale;
  }

  let multiplierBps = 100n;
  if (lv <= 10) {
    multiplierBps = 100n;
  } else if (lv <= 20) {
    multiplierBps = BigInt(130 + (lv - 10) * 15);
    materials.berlian = 1;
  } else if (lv <= 30) {
    multiplierBps = BigInt(500 + (lv - 20) * 25);
    materials.berlian = 1;
  } else if (lv <= 40) {
    multiplierBps = BigInt(750 + (lv - 30) * 50);
    materials.berlian = 2;
  } else {
    multiplierBps = BigInt(1250 + (lv - 40) * 60);
    materials.berlian = 2;
  }

  if (lv > 10) {
    materials.emas = Math.max(1, Math.floor(lv / 3));
  }
  if (lv === 35 || lv === 40 || lv === 45 || lv === 50) {
    materials.batutempa = 5;
  }

  const moneyCost = (spec.upgradeMoneyPerLevel * BigInt(lv) * multiplierBps) / 100n;
  return { moneyCost, materials };
}
