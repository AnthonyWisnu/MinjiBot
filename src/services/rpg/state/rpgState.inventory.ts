import type {
  CrateType,
  ToolType,
  PetType,
  ToolEnchantTier,
  ToolState,
  PetState,
  MemberRpgState,
} from "./rpgState.types";
import {
  MAX_PLAYER_HP,
  MAX_TOOL_LEVEL,
  ENCHANT_MIN_TOOL_LEVEL,
  DIVINE_ENCHANT_MIN_TOOL_LEVEL,
  MAX_PET_LEVEL,
  clampPetStage,
} from "./rpgState.gear";

export function getRemainingCooldownMs(
  state: MemberRpgState,
  actionKey: string,
  cooldownMs: number,
  nowMs: number,
): number {
  const lastAt = state.cooldowns[actionKey] ?? 0;
  if (lastAt <= 0) {
    return 0;
  }
  const elapsed = nowMs - lastAt;
  return elapsed >= cooldownMs ? 0 : cooldownMs - elapsed;
}

export function getRemainingJailMs(state: MemberRpgState, nowMs: number): number {
  if (state.jailedUntil <= nowMs) {
    return 0;
  }
  return state.jailedUntil - nowMs;
}

export function getRemainingUgdMs(state: MemberRpgState, nowMs: number): number {
  if (state.ugdUntil <= nowMs) {
    return 0;
  }
  return state.ugdUntil - nowMs;
}

export function withUpdatedCooldown(
  state: MemberRpgState,
  actionKey: string,
  nowMs: number,
): MemberRpgState {
  return {
    ...state,
    cooldowns: {
      ...state.cooldowns,
      [actionKey]: nowMs,
    },
  };
}

export function withClearedCooldown(state: MemberRpgState, actionKey: string): MemberRpgState {
  if (!(actionKey in state.cooldowns)) {
    return state;
  }
  const nextCooldowns: Record<string, number> = {};
  for (const [k, v] of Object.entries(state.cooldowns)) {
    if (k !== actionKey) {
      nextCooldowns[k] = v;
    }
  }
  return {
    ...state,
    cooldowns: nextCooldowns,
  };
}

export function withJailUntil(state: MemberRpgState, untilMs: number): MemberRpgState {
  return {
    ...state,
    jailedUntil: Math.max(state.jailedUntil, untilMs),
  };
}

export function withUgdUntil(state: MemberRpgState, untilMs: number): MemberRpgState {
  return {
    ...state,
    ugdUntil: Math.max(state.ugdUntil, untilMs),
  };
}

export function withClearedUgd(state: MemberRpgState): MemberRpgState {
  if (state.ugdUntil === 0) {
    return state;
  }
  return {
    ...state,
    ugdUntil: 0,
  };
}

export function withHp(state: MemberRpgState, nextHp: number): MemberRpgState {
  return {
    ...state,
    hp: Math.max(0, Math.min(MAX_PLAYER_HP, Math.floor(nextHp))),
  };
}

export function withItemDelta(
  state: MemberRpgState,
  itemKey: string,
  delta: number,
): MemberRpgState {
  const key = itemKey.toLowerCase();
  const current = state.items[key] ?? 0;
  const nextQty = Math.max(0, Math.floor(current + delta));
  const nextItems: Record<string, number> = {};
  for (const [k, v] of Object.entries(state.items)) {
    if (k !== key) {
      nextItems[k] = v;
    }
  }
  if (nextQty > 0) {
    nextItems[key] = nextQty;
  }
  return {
    ...state,
    items: nextItems,
  };
}

export function withItemsDelta(
  state: MemberRpgState,
  deltas: Record<string, number>,
): MemberRpgState {
  let next = state;
  for (const [key, delta] of Object.entries(deltas)) {
    if (delta !== 0) {
      next = withItemDelta(next, key, delta);
    }
  }
  return next;
}

export function withCrateDelta(
  state: MemberRpgState,
  crate: CrateType,
  delta: number,
): MemberRpgState {
  const current = state.crates[crate];
  return {
    ...state,
    crates: {
      ...state.crates,
      [crate]: Math.max(0, Math.floor(current + delta)),
    },
  };
}

export function getEnchantTierIndex(tier: ToolEnchantTier): 0 | 1 | 2 | 3 {
  if (tier === "divine") return 3;
  if (tier === "mythic") return 2;
  if (tier === "epic") return 1;
  return 0;
}

export function withToolState(
  state: MemberRpgState,
  tool: ToolType,
  nextTool: ToolState,
): MemberRpgState {
  const clampedLevel = Math.max(0, Math.min(MAX_TOOL_LEVEL, Math.floor(nextTool.level)));
  const rawEnchant =
    clampedLevel >= ENCHANT_MIN_TOOL_LEVEL
      ? nextTool.enchant !== undefined
        ? nextTool.enchant
        : (state.tools[tool].enchant ?? null)
      : null;
  const resolvedEnchant =
    rawEnchant?.tier === "divine" && clampedLevel < DIVINE_ENCHANT_MIN_TOOL_LEVEL
      ? { ...rawEnchant, tier: "mythic" as const }
      : rawEnchant;

  return {
    ...state,
    tools: {
      ...state.tools,
      [tool]: {
        level: clampedLevel,
        durability: Math.max(0, Math.min(100, Math.floor(nextTool.durability))),
        ...(resolvedEnchant ? { enchant: { ...resolvedEnchant } } : {}),
      },
    },
  };
}

export function withPetState(
  state: MemberRpgState,
  pet: PetType,
  nextPet: PetState,
): MemberRpgState {
  const prevStage = clampPetStage(state.pets[pet].stage);
  return {
    ...state,
    pets: {
      ...state.pets,
      [pet]: {
        level: Math.max(0, Math.min(MAX_PET_LEVEL, Math.floor(nextPet.level))),
        exp: Math.max(0, Math.floor(nextPet.exp)),
        hunger: Math.max(0, Math.min(100, Math.floor(nextPet.hunger))),
        stage: nextPet.stage !== undefined ? clampPetStage(nextPet.stage) : prevStage,
      },
    },
  };
}

export function withDailyShopCrateBuy(
  state: MemberRpgState,
  dateKey: string,
  count: number,
): MemberRpgState {
  return {
    ...state,
    dailyShopCrateBuy: { dateKey, count: Math.max(0, Math.floor(count)) },
  };
}

export function withDailyShopRareBuy(
  state: MemberRpgState,
  dateKey: string,
  berlian: number,
  batutempa: number,
): MemberRpgState {
  return {
    ...state,
    dailyShopRareBuy: {
      dateKey,
      berlian: Math.max(0, Math.floor(berlian)),
      batutempa: Math.max(0, Math.floor(batutempa)),
    },
  };
}

export function withActivePetId(state: MemberRpgState, petId: PetType | null): MemberRpgState {
  return {
    ...state,
    activePetId: petId,
  };
}

export function withDailyTransferOut(
  state: MemberRpgState,
  dateKey: string,
  amount: bigint,
): MemberRpgState {
  return {
    ...state,
    dailyTransferOut: {
      dateKey,
      amount: (amount > 0n ? amount : 0n).toString(),
    },
  };
}

export function withAutoWealthTaxDay(state: MemberRpgState, dateKey: string): MemberRpgState {
  return {
    ...state,
    autoWealthTaxDay: dateKey.slice(0, 16),
  };
}

export function getPendingWealthTax(state: MemberRpgState): bigint {
  try {
    const val = BigInt(state.pendingWealthTax || "0");
    return val > 0n ? val : 0n;
  } catch {
    return 0n;
  }
}

export function withPendingWealthTax(state: MemberRpgState, amount: bigint): MemberRpgState {
  const safe = amount > 0n ? amount : 0n;
  return {
    ...state,
    pendingWealthTax: safe.toString(),
  };
}
