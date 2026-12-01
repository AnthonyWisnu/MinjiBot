import type { Prisma } from "@prisma/client";
import type { GroupEventTenantClient } from "../../group/groupEventState.store";
import type { GroupAuctionSession } from "./social.types";
import type { SocialTx } from "./social.ports";

export interface SocialDb {
  $transaction<T>(fn: (tx: SocialTx) => Promise<T>): Promise<T>;
  tenantGroup?: GroupEventTenantClient;
}

export function parsePersistedAuctionSection(
  groupJid: string,
  raw: unknown,
): GroupAuctionSession | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const a = raw as Record<string, unknown>;
  if (
    typeof a.sellerJid === "string" &&
    a.sellerJid.length > 0 &&
    typeof a.itemName === "string" &&
    typeof a.startPrice === "string" &&
    /^\d+$/.test(a.startPrice) &&
    typeof a.currentBid === "string" &&
    /^\d+$/.test(a.currentBid) &&
    typeof a.createdAt === "number" &&
    typeof a.expiresAt === "number"
  ) {
    return {
      groupJid,
      sellerJid: a.sellerJid,
      itemName: a.itemName.slice(0, 60),
      startPrice: BigInt(a.startPrice),
      currentBid: BigInt(a.currentBid),
      highestBidderJid: typeof a.highestBidderJid === "string" ? a.highestBidderJid : null,
      createdAt: Math.floor(a.createdAt),
      expiresAt: Math.floor(a.expiresAt),
    };
  }
  return null;
}

export function serializePersistedAuctionSection(
  session: GroupAuctionSession | null,
): Prisma.InputJsonValue | null {
  if (!session) return null;
  return {
    sellerJid: session.sellerJid,
    itemName: session.itemName,
    startPrice: session.startPrice.toString(),
    currentBid: session.currentBid.toString(),
    highestBidderJid: session.highestBidderJid,
    createdAt: session.createdAt,
    expiresAt: session.expiresAt,
  };
}

export function slugifyClanName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
