export const SLOT_FRUIT_SYMBOLS = ["Ceri", "Anggur", "Semangka", "Jeruk", "Lemon"] as const;
export const SLOT_SYMBOLS = [...SLOT_FRUIT_SYMBOLS, "7"] as const;
export type SlotSymbol = (typeof SLOT_SYMBOLS)[number];
export type SlotStatus = "super_jackpot" | "jackpot" | "match_two" | "loss";

export interface SlotRoll {
  reels: [SlotSymbol, SlotSymbol, SlotSymbol];
  status: SlotStatus;
  payoutPercent: number;
  xp: number;
}

export function rollSlot(random: () => number = Math.random): SlotRoll {
  const roll = random();
  if (roll < 0.01) return { reels: ["7", "7", "7"], status: "super_jackpot", payoutPercent: 1_000, xp: 25 };
  const fruit = SLOT_FRUIT_SYMBOLS[Math.floor(random() * SLOT_FRUIT_SYMBOLS.length)] ?? "Ceri";
  if (roll < 0.05) return { reels: [fruit, fruit, fruit], status: "jackpot", payoutPercent: 500, xp: 15 };
  if (roll < 0.55) {
    const other = SLOT_FRUIT_SYMBOLS.find((symbol) => symbol !== fruit) ?? "Anggur";
    return { reels: [fruit, fruit, other], status: "match_two", payoutPercent: 130, xp: 5 };
  }
  return { reels: ["Ceri", "Anggur", "Semangka"], status: "loss", payoutPercent: 0, xp: 2 };
}
