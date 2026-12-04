import type { Prisma } from "@prisma/client";
import { InvalidAmountError } from "../../../types/memberEconomy";
import {
  getDailyTransferInCap,
  getDailyTransferOutCap,
  TRANSFER_BASE_FEE_PCT,
  TRANSFER_OUT_COOLDOWN_MS,
  TRANSFER_PAIR_COOLDOWN_MS,
  TRANSFER_REPEAT_2_FEE_PCT,
  TRANSFER_REPEAT_3_PLUS_FEE_PCT,
} from "../../member/wallet/wallet.constants";

function formatRp(amount: bigint): string {
  return `Rp ${amount.toLocaleString("id-ID")}`;
}

export const TRANSFER_PAIR_ROLLING_WINDOW_MS = 24 * 60 * 60 * 1000;
export const TRANSFER_MAX_STORED_PAIRS = 20;

export interface TransferPairUsage {
  windowStartAt: number;
  lastAt: number;
  count: number;
  amount: string;
}

export interface DailyTransferOutState {
  dateKey: string;
  amount: string;
  lastOutAt?: number;
  pairs?: Record<string, TransferPairUsage>;
}

export interface DailyTransferInState {
  dateKey: string;
  amount: string;
}

export interface EvaluateTransferPolicyInput {
  senderTransferOut: DailyTransferOutState;
  targetTransferIn: DailyTransferInState;
  targetKey: string;
  amount: bigint;
  senderLevel: number;
  targetLevel: number;
  todayKey: string;
  nowMs: number;
}

export interface EvaluateTransferPolicyResult {
  nextTransferOut: DailyTransferOutState;
  nextTransferIn: DailyTransferInState;
  feePct: bigint;
  fee: bigint;
  receivedAmount: bigint;
  pairCount24h: number;
}

function parseDigitsBigIntString(value: unknown): string {
  return typeof value === "string" && /^\d+$/.test(value) ? value : "0";
}

function formatWaitDuration(ms: number): string {
  const totalSec = Math.max(1, Math.ceil(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  if (hours > 0) return `${String(hours)}j ${String(minutes)}m`;
  if (minutes > 0) return `${String(minutes)}m ${String(seconds)}d`;
  return `${String(seconds)} detik`;
}

export function parseDailyTransferIn(raw?: unknown): DailyTransferInState {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { dateKey: "", amount: "0" };
  }
  const obj = raw as Record<string, unknown>;
  return {
    dateKey: typeof obj.dateKey === "string" ? obj.dateKey.slice(0, 16) : "",
    amount: parseDigitsBigIntString(obj.amount),
  };
}

export function parseDailyTransferOut(raw?: unknown): DailyTransferOutState {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { dateKey: "", amount: "0" };
  }
  const obj = raw as Record<string, unknown>;
  const dateKey = typeof obj.dateKey === "string" ? obj.dateKey.slice(0, 16) : "";
  const amount = parseDigitsBigIntString(obj.amount);
  const lastOutAt =
    typeof obj.lastOutAt === "number" && Number.isFinite(obj.lastOutAt) && obj.lastOutAt > 0
      ? Math.floor(obj.lastOutAt)
      : undefined;

  let pairs: Record<string, TransferPairUsage> | undefined;
  if (obj.pairs && typeof obj.pairs === "object" && !Array.isArray(obj.pairs)) {
    const parsedPairs: Record<string, TransferPairUsage> = {};
    for (const [jid, val] of Object.entries(obj.pairs as Record<string, unknown>).slice(
      0,
      TRANSFER_MAX_STORED_PAIRS,
    )) {
      if (!val || typeof val !== "object" || Array.isArray(val)) continue;
      const rec = val as Record<string, unknown>;
      const windowStartAt =
        typeof rec.windowStartAt === "number" && Number.isFinite(rec.windowStartAt) && rec.windowStartAt > 0
          ? Math.floor(rec.windowStartAt)
          : 0;
      const lastAt =
        typeof rec.lastAt === "number" && Number.isFinite(rec.lastAt) && rec.lastAt > 0
          ? Math.floor(rec.lastAt)
          : 0;
      const count =
        typeof rec.count === "number" && Number.isInteger(rec.count) && rec.count > 0
          ? rec.count
          : 0;
      if (windowStartAt > 0 && lastAt > 0 && count > 0) {
        parsedPairs[jid] = {
          windowStartAt,
          lastAt,
          count,
          amount: parseDigitsBigIntString(rec.amount),
        };
      }
    }
    if (Object.keys(parsedPairs).length > 0) {
      pairs = parsedPairs;
    }
  }

  return {
    dateKey,
    amount,
    ...(lastOutAt !== undefined ? { lastOutAt } : {}),
    ...(pairs ? { pairs } : {}),
  };
}

export function serializeDailyTransferOut(state: DailyTransferOutState): Prisma.JsonObject {
  const result: Prisma.JsonObject = {
    dateKey: state.dateKey,
    amount: state.amount,
  };
  if (state.lastOutAt && state.lastOutAt > 0) {
    result.lastOutAt = state.lastOutAt;
  }
  if (state.pairs && Object.keys(state.pairs).length > 0) {
    const serializedPairs: Record<string, Prisma.JsonObject> = {};
    for (const [k, v] of Object.entries(state.pairs)) {
      serializedPairs[k] = {
        windowStartAt: v.windowStartAt,
        lastAt: v.lastAt,
        count: v.count,
        amount: v.amount,
      };
    }
    result.pairs = serializedPairs;
  }
  return result;
}

function pruneTransferPairs(
  existing: Record<string, TransferPairUsage> | undefined,
  nowMs: number,
  targetKey: string,
  nextPair: TransferPairUsage,
): Record<string, TransferPairUsage> {
  const entries = Object.entries(existing ?? {})
    .filter(
      ([k, v]) =>
        k !== targetKey &&
        v.windowStartAt > 0 &&
        nowMs >= v.windowStartAt &&
        nowMs - v.windowStartAt < TRANSFER_PAIR_ROLLING_WINDOW_MS,
    )
    .sort(([, a], [, b]) => b.lastAt - a.lastAt)
    .slice(0, TRANSFER_MAX_STORED_PAIRS - 1);
  return {
    ...Object.fromEntries(entries),
    [targetKey]: nextPair,
  };
}

export function evaluateMoneyTransferPolicy(
  input: EvaluateTransferPolicyInput,
): EvaluateTransferPolicyResult {
  const {
    senderTransferOut,
    targetTransferIn,
    targetKey,
    amount,
    senderLevel,
    targetLevel,
    todayKey,
    nowMs,
  } = input;

  const lastOutAt = senderTransferOut.lastOutAt ?? 0;
  if (lastOutAt > 0 && nowMs >= lastOutAt && nowMs - lastOutAt < TRANSFER_OUT_COOLDOWN_MS) {
    const remaining = TRANSFER_OUT_COOLDOWN_MS - (nowMs - lastOutAt);
    throw new InvalidAmountError(
      `Jeda transfer keluar belum selesai. Tunggu ${formatWaitDuration(remaining)} sebelum mengirim lagi.`,
    );
  }

  const sentToday =
    senderTransferOut.dateKey === todayKey ? BigInt(senderTransferOut.amount || "0") : 0n;
  const senderCap = getDailyTransferOutCap(senderLevel);
  if (sentToday + amount > senderCap) {
    const remainingOut = senderCap > sentToday ? senderCap - sentToday : 0n;
    throw new InvalidAmountError(
      `Batas transfer keluar harianmu (${formatRp(senderCap)} untuk Lv.${String(senderLevel)}) tercapai. Sisa kuota hari ini: ${formatRp(remainingOut)}.`,
    );
  }

  const receivedToday =
    targetTransferIn.dateKey === todayKey ? BigInt(targetTransferIn.amount || "0") : 0n;
  const targetCap = getDailyTransferInCap(targetLevel);
  if (receivedToday + amount > targetCap) {
    const remainingIn = targetCap > receivedToday ? targetCap - receivedToday : 0n;
    throw new InvalidAmountError(
      `Batas terima transfer harian penerima (${formatRp(targetCap)} untuk Lv.${String(targetLevel)}) tercapai. Sisa kuota masuk penerima hari ini: ${formatRp(remainingIn)}.`,
    );
  }

  const existingPair = senderTransferOut.pairs?.[targetKey];
  const pairActive =
    existingPair !== undefined &&
    existingPair.windowStartAt > 0 &&
    nowMs >= existingPair.windowStartAt &&
    nowMs - existingPair.windowStartAt < TRANSFER_PAIR_ROLLING_WINDOW_MS;

  if (
    pairActive &&
    existingPair.lastAt > 0 &&
    nowMs >= existingPair.lastAt &&
    nowMs - existingPair.lastAt < TRANSFER_PAIR_COOLDOWN_MS
  ) {
    const remainingPair = TRANSFER_PAIR_COOLDOWN_MS - (nowMs - existingPair.lastAt);
    throw new InvalidAmountError(
      `Jeda transfer ke penerima yang sama belum selesai. Tunggu ${formatWaitDuration(remainingPair)} lagi.`,
    );
  }

  const priorCount = pairActive ? existingPair.count : 0;
  const priorAmount = pairActive ? BigInt(existingPair.amount || "0") : 0n;
  if (priorAmount + amount > targetCap) {
    const remainingPairQuota = targetCap > priorAmount ? targetCap - priorAmount : 0n;
    throw new InvalidAmountError(
      `Batas transfer 24 jam ke penerima yang sama (${formatRp(targetCap)}) tercapai. Sisa kuota 24 jam pasangan ini: ${formatRp(remainingPairQuota)}.`,
    );
  }

  const feePct =
    priorCount === 0
      ? TRANSFER_BASE_FEE_PCT
      : priorCount === 1
        ? TRANSFER_REPEAT_2_FEE_PCT
        : TRANSFER_REPEAT_3_PLUS_FEE_PCT;
  const fee = (amount * feePct) / 100n;
  const receivedAmount = amount - fee;

  const nextPair: TransferPairUsage = {
    windowStartAt: pairActive ? existingPair.windowStartAt : nowMs,
    lastAt: nowMs,
    count: priorCount + 1,
    amount: (priorAmount + amount).toString(),
  };

  return {
    nextTransferOut: {
      dateKey: todayKey,
      amount: (sentToday + amount).toString(),
      lastOutAt: nowMs,
      pairs: pruneTransferPairs(senderTransferOut.pairs, nowMs, targetKey, nextPair),
    },
    nextTransferIn: {
      dateKey: todayKey,
      amount: (receivedToday + amount).toString(),
    },
    feePct,
    fee,
    receivedAmount,
    pairCount24h: nextPair.count,
  };
}
