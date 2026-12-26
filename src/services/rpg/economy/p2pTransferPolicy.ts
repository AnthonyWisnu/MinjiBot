import type { Prisma } from "@prisma/client";
import { InvalidAmountError } from "../../../types/memberEconomy";
import { formatRupiah } from "../../../utils/currency";
import {
  getWeeklyTransferInCap,
  getDailyTransferOutCap,
  TRANSFER_BASE_FEE_PCT,
  TRANSFER_OUT_COOLDOWN_MS,
  TRANSFER_PAIR_COOLDOWN_MS,
  TRANSFER_PROGRESSIVE_TAX_WINDOW_MS,
  TRANSFER_REPEAT_2_FEE_PCT,
  TRANSFER_REPEAT_3_PLUS_FEE_PCT,
  TRANSFER_WEEKLY_WINDOW_MS,
} from "../../member/wallet/wallet.constants";

export const TRANSFER_PAIR_ROLLING_WINDOW_MS = TRANSFER_WEEKLY_WINDOW_MS;
export const TRANSFER_MAX_STORED_PAIRS = 20;

export interface TransferPairUsage {
  windowStartAt: number;
  lastAt: number;
  count: number;
  amount: string;
  burstWindowStartAt?: number;
  burstCount?: number;
}

export interface DailyTransferOutState {
  dateKey: string;
  amount: string;
  lastOutAt?: number;
  pairs?: Record<string, TransferPairUsage>;
}

export interface DailyTransferInState {
  dateKey: string;
  windowStartAt?: number;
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
  const windowStartAt =
    typeof obj.windowStartAt === "number" &&
    Number.isFinite(obj.windowStartAt) &&
    obj.windowStartAt > 0
      ? Math.floor(obj.windowStartAt)
      : undefined;
  return {
    dateKey: typeof obj.dateKey === "string" ? obj.dateKey.slice(0, 16) : "",
    ...(windowStartAt !== undefined ? { windowStartAt } : {}),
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
        typeof rec.windowStartAt === "number" &&
        Number.isFinite(rec.windowStartAt) &&
        rec.windowStartAt > 0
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
        const burstWindowStartAt =
          typeof rec.burstWindowStartAt === "number" &&
          Number.isFinite(rec.burstWindowStartAt) &&
          rec.burstWindowStartAt > 0
            ? Math.floor(rec.burstWindowStartAt)
            : undefined;
        const burstCount =
          typeof rec.burstCount === "number" &&
          Number.isInteger(rec.burstCount) &&
          rec.burstCount > 0
            ? rec.burstCount
            : undefined;
        parsedPairs[jid] = {
          windowStartAt,
          lastAt,
          count,
          amount: parseDigitsBigIntString(rec.amount),
          ...(burstWindowStartAt !== undefined ? { burstWindowStartAt } : {}),
          ...(burstCount !== undefined ? { burstCount } : {}),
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
        ...(v.burstWindowStartAt && v.burstWindowStartAt > 0
          ? { burstWindowStartAt: v.burstWindowStartAt }
          : {}),
        ...(v.burstCount && v.burstCount > 0 ? { burstCount: v.burstCount } : {}),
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

export interface ConsumeWeeklyTransferInInput {
  targetTransferIn: DailyTransferInState;
  targetLevel: number;
  amount: bigint;
  todayKey: string;
  nowMs: number;
  limitContextLabel?: string;
}

/** Menghitung dan memperbarui kuota masuk mingguan (rolling 7 hari) penerima P2P / bounty. */
export function consumeWeeklyTransferInCap(input: ConsumeWeeklyTransferInInput): {
  nextTransferIn: DailyTransferInState;
  receivedInWindow: bigint;
  targetCap: bigint;
} {
  const { targetTransferIn, targetLevel, amount, todayKey, nowMs, limitContextLabel } = input;
  const hasInWindowStart = (targetTransferIn.windowStartAt ?? 0) > 0;
  const inWindowActive = hasInWindowStart
    ? nowMs >= (targetTransferIn.windowStartAt ?? 0) &&
      nowMs - (targetTransferIn.windowStartAt ?? 0) < TRANSFER_PAIR_ROLLING_WINDOW_MS
    : targetTransferIn.dateKey === todayKey && BigInt(targetTransferIn.amount || "0") > 0n;
  const receivedInWindow = inWindowActive ? BigInt(targetTransferIn.amount || "0") : 0n;
  const targetCap = getWeeklyTransferInCap(targetLevel);
  if (receivedInWindow + amount > targetCap) {
    const remainingIn = targetCap > receivedInWindow ? targetCap - receivedInWindow : 0n;
    const label = limitContextLabel ?? "Batas terima dana mingguan penerima";
    throw new InvalidAmountError(
      `${label} (${formatRupiah(targetCap)} per 7 hari untuk Lv.${String(targetLevel)}) tercapai. Sisa kuota masuk 7 hari: ${formatRupiah(remainingIn)}.`,
    );
  }
  return {
    nextTransferIn: {
      dateKey: todayKey,
      windowStartAt: inWindowActive && hasInWindowStart ? targetTransferIn.windowStartAt : nowMs,
      amount: (receivedInWindow + amount).toString(),
    },
    receivedInWindow,
    targetCap,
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
      `Batas transfer keluar harianmu (${formatRupiah(senderCap)} untuk Lv.${String(senderLevel)}) tercapai. Sisa kuota hari ini: ${formatRupiah(remainingOut)}.`,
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

  const burstAnchor = existingPair?.burstWindowStartAt ?? existingPair?.lastAt ?? 0;
  const burstActive =
    pairActive &&
    burstAnchor > 0 &&
    nowMs >= burstAnchor &&
    nowMs - burstAnchor < TRANSFER_PROGRESSIVE_TAX_WINDOW_MS;
  const priorBurstCount = burstActive ? (existingPair.burstCount ?? existingPair.count) : 0;

  const feePct =
    priorBurstCount === 0
      ? TRANSFER_BASE_FEE_PCT
      : priorBurstCount === 1
        ? TRANSFER_REPEAT_2_FEE_PCT
        : TRANSFER_REPEAT_3_PLUS_FEE_PCT;
  const fee = (amount * feePct) / 100n;
  const receivedAmount = amount - fee;

  // Kuota terima mingguan penerima menghitung nominal BERSIH yang benar-benar diterima (setelah fee)
  const { nextTransferIn, targetCap } = consumeWeeklyTransferInCap({
    targetTransferIn,
    targetLevel,
    amount: receivedAmount,
    todayKey,
    nowMs,
    limitContextLabel: "Batas terima transfer mingguan penerima",
  });

  const priorCount = pairActive ? existingPair.count : 0;
  const priorAmount = pairActive ? BigInt(existingPair.amount || "0") : 0n;
  if (priorAmount + receivedAmount > targetCap) {
    const remainingPairQuota = targetCap > priorAmount ? targetCap - priorAmount : 0n;
    throw new InvalidAmountError(
      `Batas transfer 7 hari ke penerima yang sama (${formatRupiah(targetCap)} untuk Lv.${String(targetLevel)}) tercapai. Sisa kuota 7 hari pasangan ini: ${formatRupiah(remainingPairQuota)}.`,
    );
  }

  const nextPair: TransferPairUsage = {
    windowStartAt: pairActive ? existingPair.windowStartAt : nowMs,
    lastAt: nowMs,
    count: priorCount + 1,
    amount: (priorAmount + receivedAmount).toString(),
    burstWindowStartAt: burstActive ? burstAnchor : nowMs,
    burstCount: priorBurstCount + 1,
  };

  return {
    nextTransferOut: {
      dateKey: todayKey,
      amount: (sentToday + amount).toString(),
      lastOutAt: nowMs,
      pairs: pruneTransferPairs(senderTransferOut.pairs, nowMs, targetKey, nextPair),
    },
    nextTransferIn,
    feePct,
    fee,
    receivedAmount,
    pairCount24h: nextPair.burstCount ?? nextPair.count,
  };
}
