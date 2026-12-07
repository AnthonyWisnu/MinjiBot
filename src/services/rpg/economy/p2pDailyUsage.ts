import { InvalidAmountError } from "../../../types/memberEconomy";
import { toWibDateKey } from "../../../utils/wibDate";
import {
  getWeeklyTransferInCap,
  TRANSFER_WEEKLY_WINDOW_MS,
} from "../../member/wallet/wallet.constants";

function formatRp(amount: bigint): string {
  return `Rp ${amount.toLocaleString("id-ID")}`;
}

export const DAILY_POINT_GIFT_CAP = 100;
export const DAILY_LIMIT_GIFT_CAP = 10;
export const DAILY_POINT_GIFT_RECEIVE_CAP = 100;
export const DAILY_LIMIT_GIFT_RECEIVE_CAP = 10;

export const DAILY_TRADE_CRATE_CAP = 5;
export const DAILY_TRADE_ITEM_CAP = 20;
export const DAILY_TRADE_CARD_CAP = 5;

export const AUCTION_PAIR_COOLDOWN_MS = 24 * 60 * 60 * 1000;
export const AUCTION_MAX_STORED_PAIRS = 20;

export interface DailyGiftOut {
  dateKey: string;
  points: number;
  limits: number;
}

export interface DailyTradeUsage {
  dateKey: string;
  crates: number;
  items: number;
  cards: number;
}

export interface DailyAuctionState {
  dateKey: string;
  windowStartAt?: number;
  receivedAmount: string;
  settledWithSellerAt?: Record<string, number>;
}

export interface BountyActivityState {
  postDateKey?: string;
  postWindowStartAt?: number;
  postAmount: string;
  targetClaimedAt?: number;
}

function parseCount(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function parseDigitsString(value: unknown): string {
  return typeof value === "string" && /^\d+$/.test(value) ? value : "0";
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

export function recordDailyGiftReceived(
  usage: DailyGiftOut,
  asset: "POINT" | "LIMIT",
  amount: number,
  now: Date,
): DailyGiftOut {
  const dateKey = toWibDateKey(now);
  const current = usage.dateKey === dateKey ? usage : { dateKey, points: 0, limits: 0 };
  const field = asset === "POINT" ? "points" : "limits";
  const cap = asset === "POINT" ? DAILY_POINT_GIFT_RECEIVE_CAP : DAILY_LIMIT_GIFT_RECEIVE_CAP;
  const left = Math.max(0, cap - current[field]);
  if (amount > left) {
    throw new InvalidAmountError(
      `Kuota terima ${asset === "POINT" ? "poin" : "limit"} penerima hari ini tersisa ${String(left)} (maks ${String(cap)}/hari).`,
    );
  }
  return { ...current, [field]: current[field] + amount };
}

export function parseDailyTradeUsage(value?: unknown): DailyTradeUsage {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { dateKey: "", crates: 0, items: 0, cards: 0 };
  }
  const raw = value as Record<string, unknown>;
  return {
    dateKey: typeof raw.dateKey === "string" ? raw.dateKey.slice(0, 10) : "",
    crates: parseCount(raw.crates),
    items: parseCount(raw.items),
    cards: parseCount(raw.cards),
  };
}

export function hasDailyTradeUsage(usage: DailyTradeUsage | undefined): boolean {
  if (!usage) return false;
  return usage.crates > 0 || usage.items > 0 || usage.cards > 0;
}

export function recordDailyTradeUsage(
  usage: DailyTradeUsage,
  itemType: "item" | "crate" | "card",
  quantity: number,
  now: Date,
  direction: "kirim" | "terima",
): DailyTradeUsage {
  const dateKey = toWibDateKey(now);
  const current = usage.dateKey === dateKey ? usage : { dateKey, crates: 0, items: 0, cards: 0 };
  const field = itemType === "crate" ? "crates" : itemType === "card" ? "cards" : "items";
  const cap =
    itemType === "crate"
      ? DAILY_TRADE_CRATE_CAP
      : itemType === "card"
        ? DAILY_TRADE_CARD_CAP
        : DAILY_TRADE_ITEM_CAP;
  const label = itemType === "crate" ? "crate" : itemType === "card" ? "kartu" : "item";
  const left = Math.max(0, cap - current[field]);
  if (quantity > left) {
    const ownerLabel = direction === "terima" ? " penerima" : "";
    throw new InvalidAmountError(
      `Kuota ${direction} barter ${label}${ownerLabel} hari ini tersisa ${String(left)} (maks ${String(cap)}/hari).`,
    );
  }
  return { ...current, [field]: current[field] + quantity };
}

export function parseDailyAuctionState(value?: unknown): DailyAuctionState {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { dateKey: "", receivedAmount: "0" };
  }
  const raw = value as Record<string, unknown>;
  const dateKey = typeof raw.dateKey === "string" ? raw.dateKey.slice(0, 10) : "";
  const windowStartAt =
    typeof raw.windowStartAt === "number" &&
    Number.isFinite(raw.windowStartAt) &&
    raw.windowStartAt > 0
      ? Math.floor(raw.windowStartAt)
      : undefined;
  const receivedAmount = parseDigitsString(raw.receivedAmount);
  let settledWithSellerAt: Record<string, number> | undefined;
  if (
    raw.settledWithSellerAt &&
    typeof raw.settledWithSellerAt === "object" &&
    !Array.isArray(raw.settledWithSellerAt)
  ) {
    const clean: Record<string, number> = {};
    for (const [jid, ts] of Object.entries(
      raw.settledWithSellerAt as Record<string, unknown>,
    ).slice(0, AUCTION_MAX_STORED_PAIRS)) {
      if (typeof ts === "number" && Number.isFinite(ts) && ts > 0) {
        clean[jid] = Math.floor(ts);
      }
    }
    if (Object.keys(clean).length > 0) settledWithSellerAt = clean;
  }
  return {
    dateKey,
    ...(windowStartAt !== undefined ? { windowStartAt } : {}),
    receivedAmount,
    ...(settledWithSellerAt ? { settledWithSellerAt } : {}),
  };
}

export function hasDailyAuctionStateData(state: DailyAuctionState | undefined): boolean {
  if (!state) return false;
  return (
    state.receivedAmount !== "0" ||
    (state.settledWithSellerAt !== undefined && Object.keys(state.settledWithSellerAt).length > 0)
  );
}

export function assertAuctionProceedsQuota(
  sellerAuctionState: DailyAuctionState,
  sellerLevel: number,
  bidAmount: bigint,
  now: Date,
): DailyAuctionState {
  const dateKey = toWibDateKey(now);
  const nowMs = now.getTime();
  const hasStart = (sellerAuctionState.windowStartAt ?? 0) > 0;
  const active = hasStart
    ? nowMs >= (sellerAuctionState.windowStartAt ?? 0) &&
      nowMs - (sellerAuctionState.windowStartAt ?? 0) < TRANSFER_WEEKLY_WINDOW_MS
    : sellerAuctionState.dateKey === dateKey &&
      BigInt(parseDigitsString(sellerAuctionState.receivedAmount)) > 0n;
  const receivedInWindow = active
    ? BigInt(parseDigitsString(sellerAuctionState.receivedAmount))
    : 0n;
  const cap = getWeeklyTransferInCap(sellerLevel);
  if (receivedInWindow + bidAmount > cap) {
    const left = cap > receivedInWindow ? cap - receivedInWindow : 0n;
    throw new InvalidAmountError(
      `Batas hasil lelang mingguan penjual (${formatRp(cap)} per 7 hari untuk Lv.${String(sellerLevel)}) tercapai. Sisa kuota masuk 7 hari: ${formatRp(left)}.`,
    );
  }
  return {
    ...sellerAuctionState,
    dateKey,
    windowStartAt: active && hasStart ? sellerAuctionState.windowStartAt : nowMs,
    receivedAmount: (receivedInWindow + bidAmount).toString(),
  };
}

export function assertAndRecordAuctionPair(
  bidderAuctionState: DailyAuctionState,
  sellerJid: string,
  nowMs: number,
): DailyAuctionState {
  const lastAt = bidderAuctionState.settledWithSellerAt?.[sellerJid] ?? 0;
  if (lastAt > 0 && nowMs >= lastAt && nowMs - lastAt < AUCTION_PAIR_COOLDOWN_MS) {
    const remainingMs = AUCTION_PAIR_COOLDOWN_MS - (nowMs - lastAt);
    const hoursLeft = Math.max(1, Math.ceil(remainingMs / (60 * 60 * 1000)));
    throw new InvalidAmountError(
      `Kamu sudah bertransaksi lelang dengan penjual ini dalam 24 jam terakhir. Tunggu sekitar ${String(hoursLeft)} jam lagi.`,
    );
  }

  const pruned = Object.entries(bidderAuctionState.settledWithSellerAt ?? {})
    .filter(
      ([k, ts]) =>
        k !== sellerJid && ts > 0 && nowMs >= ts && nowMs - ts < AUCTION_PAIR_COOLDOWN_MS,
    )
    .sort(([, a], [, b]) => b - a)
    .slice(0, AUCTION_MAX_STORED_PAIRS - 1);

  return {
    ...bidderAuctionState,
    settledWithSellerAt: {
      ...Object.fromEntries(pruned),
      [sellerJid]: nowMs,
    },
  };
}

export const BOUNTY_TARGET_WEEKLY_LOCK_MS = TRANSFER_WEEKLY_WINDOW_MS;

export function parseBountyActivity(value?: unknown): BountyActivityState {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { postAmount: "0" };
  }
  const raw = value as Record<string, unknown>;
  const postWindowStartAt =
    typeof raw.postWindowStartAt === "number" &&
    Number.isFinite(raw.postWindowStartAt) &&
    raw.postWindowStartAt > 0
      ? Math.floor(raw.postWindowStartAt)
      : undefined;
  const targetClaimedAt =
    typeof raw.targetClaimedAt === "number" &&
    Number.isFinite(raw.targetClaimedAt) &&
    raw.targetClaimedAt > 0
      ? Math.floor(raw.targetClaimedAt)
      : undefined;
  return {
    ...(typeof raw.postDateKey === "string" && raw.postDateKey
      ? { postDateKey: raw.postDateKey.slice(0, 10) }
      : {}),
    ...(postWindowStartAt !== undefined ? { postWindowStartAt } : {}),
    postAmount: parseDigitsString(raw.postAmount),
    ...(targetClaimedAt !== undefined ? { targetClaimedAt } : {}),
  };
}

export function hasBountyActivityData(state: BountyActivityState | undefined): boolean {
  if (!state) return false;
  return state.postAmount !== "0" || (state.targetClaimedAt ?? 0) > 0;
}

/** Memvalidasi dan mencatat kuota pasang sayembara buronan mingguan (rolling 7 hari). */
export function recordWeeklyBountyPost(
  state: BountyActivityState,
  posterLevel: number,
  amount: bigint,
  now: Date,
): BountyActivityState {
  const dateKey = toWibDateKey(now);
  const nowMs = now.getTime();
  const hasStart = (state.postWindowStartAt ?? 0) > 0;
  const active = hasStart
    ? nowMs >= (state.postWindowStartAt ?? 0) &&
      nowMs - (state.postWindowStartAt ?? 0) < TRANSFER_WEEKLY_WINDOW_MS
    : state.postDateKey === dateKey && BigInt(parseDigitsString(state.postAmount)) > 0n;
  const postedInWindow = active ? BigInt(parseDigitsString(state.postAmount)) : 0n;
  const cap = getWeeklyTransferInCap(posterLevel);
  if (postedInWindow + amount > cap) {
    const left = cap > postedInWindow ? cap - postedInWindow : 0n;
    throw new InvalidAmountError(
      `Batas pasang sayembara mingguanmu (${formatRp(cap)} per 7 hari untuk Lv.${String(posterLevel)}) tercapai. Sisa kuota pasang 7 hari: ${formatRp(left)}.`,
    );
  }
  return {
    ...state,
    postDateKey: dateKey,
    postWindowStartAt: active && hasStart ? state.postWindowStartAt : nowMs,
    postAmount: (postedInWindow + amount).toString(),
  };
}

/** Menolak target buronan bila baru saja berhasil ditangkap dalam 7 hari terakhir. */
export function assertBountyTargetCooldownClear(
  targetActivity: BountyActivityState,
  nowMs: number,
): void {
  const claimedAt = targetActivity.targetClaimedAt ?? 0;
  if (claimedAt > 0 && nowMs >= claimedAt && nowMs - claimedAt < BOUNTY_TARGET_WEEKLY_LOCK_MS) {
    const remMs = BOUNTY_TARGET_WEEKLY_LOCK_MS - (nowMs - claimedAt);
    const hours = Math.max(1, Math.ceil(remMs / (60 * 60 * 1000)));
    throw new InvalidAmountError(
      `Target ini baru saja tertangkap sebagai buronan dan masih dalam perlindungan mingguan. Bisa ditarget/diburu lagi dalam sekitar ${String(hours)} jam.`,
    );
  }
}
