import type { SuitChoice, BlackjackCard } from "./casino.types";

export const RANKS: readonly { rank: string; value: number }[] = [
  { rank: "2", value: 2 },
  { rank: "3", value: 3 },
  { rank: "4", value: 4 },
  { rank: "5", value: 5 },
  { rank: "6", value: 6 },
  { rank: "7", value: 7 },
  { rank: "8", value: 8 },
  { rank: "9", value: 9 },
  { rank: "10", value: 10 },
  { rank: "J", value: 10 },
  { rank: "Q", value: 10 },
  { rank: "K", value: 10 },
  { rank: "A", value: 11 },
];

export const SUITS = ["♠️", "♥️", "♦️", "♣️"] as const;

const LEGACY_SUIT_ICONS: Readonly<Record<string, string>> = {
  Sekop: "♠️",
  Hati: "♥️",
  Wajik: "♦️",
  Keriting: "♣️",
};

export function formatCardSuit(suit: string): string {
  return LEGACY_SUIT_ICONS[suit] ?? suit;
}

export function formatCard(card: Pick<BlackjackCard, "rank" | "suit">): string {
  return `[${card.rank}${formatCardSuit(card.suit)}]`;
}

export const ROULETTE_RED_NUMS = new Set([
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36,
]);

export function computeBlackjackTotal(hand: readonly BlackjackCard[]): number {
  let total = 0;
  let aces = 0;
  for (const c of hand) {
    total += c.value;
    if (c.rank === "A") aces += 1;
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces -= 1;
  }
  return total;
}

export function formatHand(hand: readonly BlackjackCard[]): string {
  return hand.map((c) => formatCard(c)).join(" ");
}

export function evaluateSuitWinner(a: SuitChoice, b: SuitChoice): "a" | "b" | "draw" {
  if (a === b) return "draw";
  if (
    (a === "batu" && b === "gunting") ||
    (a === "gunting" && b === "kertas") ||
    (a === "kertas" && b === "batu")
  ) {
    return "a";
  }
  return "b";
}

export function computeHiLowProfitPercent(
  firstValue: number,
  guess: "tinggi" | "rendah",
): { winCount: number; profitPercent: number } {
  const winCount = RANKS.filter((r) =>
    guess === "tinggi" ? r.value > firstValue : r.value < firstValue,
  ).length;
  if (winCount <= 0) {
    return { winCount: 0, profitPercent: 0 };
  }
  const profitPercent = Math.max(0, Math.floor(1235 / winCount - 100));
  return { winCount, profitPercent };
}

export function getJakartaDayInt(nowMs: number): number {
  const s = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(nowMs));
  return Number.parseInt(s.replace(/-/g, ""), 10);
}
