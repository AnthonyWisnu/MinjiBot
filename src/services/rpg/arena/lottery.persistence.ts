import type { Prisma } from "@prisma/client";
import { LOTTERY_BASE_SEED_POOL } from "./arena.constants";
import type { LotteryTicketEntry, GroupLotteryState } from "./arena.types";

export function parsePersistedLotterySection(
  groupJid: string,
  raw: unknown,
): GroupLotteryState | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const roundNumber =
    typeof obj.roundNumber === "number" && Number.isInteger(obj.roundNumber) && obj.roundNumber >= 1
      ? obj.roundNumber
      : 1;
  const jackpotPool =
    typeof obj.jackpotPool === "string" && /^\d+$/.test(obj.jackpotPool)
      ? BigInt(obj.jackpotPool)
      : LOTTERY_BASE_SEED_POOL;
  const tickets: LotteryTicketEntry[] = [];
  if (Array.isArray(obj.tickets)) {
    for (const item of obj.tickets) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const t = item as Record<string, unknown>;
      if (
        typeof t.userJid === "string" &&
        t.userJid.length > 0 &&
        typeof t.number === "number" &&
        Number.isInteger(t.number) &&
        t.number >= 0 &&
        t.number <= 99
      ) {
        tickets.push({ userJid: t.userJid, number: t.number });
      }
    }
  }
  const lastWinningNumber =
    typeof obj.lastWinningNumber === "number" &&
    Number.isInteger(obj.lastWinningNumber) &&
    obj.lastWinningNumber >= 0 &&
    obj.lastWinningNumber <= 99
      ? obj.lastWinningNumber
      : null;
  const lastWinners: string[] = [];
  if (Array.isArray(obj.lastWinners)) {
    for (const w of obj.lastWinners) {
      if (typeof w === "string" && w.length > 0) {
        lastWinners.push(w);
      }
    }
  }
  const lastPayoutEach =
    typeof obj.lastPayoutEach === "string" && /^\d+$/.test(obj.lastPayoutEach)
      ? BigInt(obj.lastPayoutEach)
      : 0n;
  const lastOutcome: GroupLotteryState["lastOutcome"] =
    obj.lastOutcome === "jackpot" ||
    obj.lastOutcome === "consolation" ||
    obj.lastOutcome === "rollover"
      ? obj.lastOutcome
      : null;

  const lastDrawnAt =
    typeof obj.lastDrawnAt === "number" && Number.isFinite(obj.lastDrawnAt) && obj.lastDrawnAt >= 0
      ? obj.lastDrawnAt
      : 0;
  const seedFunded = typeof obj.seedFunded === "boolean" ? obj.seedFunded : false;

  return {
    groupJid,
    roundNumber,
    jackpotPool,
    tickets,
    lastWinningNumber,
    lastWinners,
    lastPayoutEach,
    lastOutcome,
    lastDrawnAt,
    seedFunded,
  };
}

export function serializePersistedLotterySection(state: GroupLotteryState): Prisma.InputJsonValue {
  return {
    roundNumber: state.roundNumber,
    jackpotPool: state.jackpotPool.toString(),
    tickets: state.tickets.map((t) => ({ userJid: t.userJid, number: t.number })),
    lastWinningNumber: state.lastWinningNumber,
    lastWinners: state.lastWinners.slice(0, 20),
    lastPayoutEach: state.lastPayoutEach.toString(),
    lastOutcome: state.lastOutcome,
    lastDrawnAt: state.lastDrawnAt ?? 0,
    seedFunded: state.seedFunded ?? false,
  };
}
