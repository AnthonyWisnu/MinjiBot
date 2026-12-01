import { InvalidAmountError } from "../../../types/memberEconomy";
import { toWibDateKey } from "../../../utils/wibDate";

export const DAILY_POINT_GIFT_CAP = 100;
export const DAILY_LIMIT_GIFT_CAP = 10;

export interface DailyGiftOut {
  dateKey: string;
  points: number;
  limits: number;
}

function parseCount(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

export function parseDailyGiftOut(value?: unknown): DailyGiftOut {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { dateKey: "", points: 0, limits: 0 };
  }
  const raw = value as Record<string, unknown>;
  return {
    dateKey: typeof raw.dateKey === "string" ? raw.dateKey.slice(0, 10) : "",
    points: parseCount(raw.points),
    limits: parseCount(raw.limits),
  };
}

export function recordDailyGift(
  usage: DailyGiftOut,
  asset: "POINT" | "LIMIT",
  amount: number,
  now: Date,
): DailyGiftOut {
  const dateKey = toWibDateKey(now);
  const current = usage.dateKey === dateKey ? usage : { dateKey, points: 0, limits: 0 };
  const field = asset === "POINT" ? "points" : "limits";
  const cap = asset === "POINT" ? DAILY_POINT_GIFT_CAP : DAILY_LIMIT_GIFT_CAP;
  const left = Math.max(0, cap - current[field]);
  if (amount > left) {
    throw new InvalidAmountError(
      `Kuota kirim ${asset === "POINT" ? "poin" : "limit"} hari ini tersisa ${String(left)}.`,
    );
  }
  return { ...current, [field]: current[field] + amount };
}
