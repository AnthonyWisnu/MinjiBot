import type { Prisma } from "@prisma/client";
import type { ActiveDanaKaget, ActivePoinKaget } from "./arena.types";

export function parsePersistedDropsSection(
  groupJid: string,
  raw: unknown,
): { dana: ActiveDanaKaget | null; poin: ActivePoinKaget | null } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { dana: null, poin: null };
  }
  const obj = raw as Record<string, unknown>;

  let dana: ActiveDanaKaget | null = null;
  if (obj.dana && typeof obj.dana === "object" && !Array.isArray(obj.dana)) {
    const d = obj.dana as Record<string, unknown>;
    if (
      typeof d.creatorJid === "string" &&
      d.creatorJid.length > 0 &&
      typeof d.totalAmount === "string" &&
      /^\d+$/.test(d.totalAmount) &&
      typeof d.remainingAmount === "string" &&
      /^\d+$/.test(d.remainingAmount) &&
      typeof d.totalQuota === "number" &&
      typeof d.remainingQuota === "number" &&
      typeof d.createdAt === "number" &&
      typeof d.expiresAt === "number"
    ) {
      const claimedBy = new Map<string, bigint>();
      if (d.claimedBy && typeof d.claimedBy === "object" && !Array.isArray(d.claimedBy)) {
        for (const [jid, amt] of Object.entries(d.claimedBy as Record<string, unknown>)) {
          if (typeof amt === "string" && /^\d+$/.test(amt)) {
            claimedBy.set(jid, BigInt(amt));
          }
        }
      }
      dana = {
        groupJid,
        creatorJid: d.creatorJid,
        totalAmount: BigInt(d.totalAmount),
        remainingAmount: BigInt(d.remainingAmount),
        totalQuota: Math.max(1, Math.floor(d.totalQuota)),
        remainingQuota: Math.max(0, Math.floor(d.remainingQuota)),
        claimedBy,
        createdAt: Math.floor(d.createdAt),
        expiresAt: Math.floor(d.expiresAt),
      };
    }
  }

  let poin: ActivePoinKaget | null = null;
  if (obj.poin && typeof obj.poin === "object" && !Array.isArray(obj.poin)) {
    const p = obj.poin as Record<string, unknown>;
    if (
      typeof p.creatorJid === "string" &&
      p.creatorJid.length > 0 &&
      typeof p.totalPoints === "number" &&
      typeof p.remainingPoints === "number" &&
      typeof p.totalQuota === "number" &&
      typeof p.remainingQuota === "number" &&
      typeof p.createdAt === "number" &&
      typeof p.expiresAt === "number"
    ) {
      const claimedBy = new Map<string, number>();
      if (p.claimedBy && typeof p.claimedBy === "object" && !Array.isArray(p.claimedBy)) {
        for (const [jid, pts] of Object.entries(p.claimedBy as Record<string, unknown>)) {
          if (typeof pts === "number" && Number.isFinite(pts) && pts >= 0) {
            claimedBy.set(jid, Math.floor(pts));
          }
        }
      }
      poin = {
        groupJid,
        creatorJid: p.creatorJid,
        totalPoints: Math.max(1, Math.floor(p.totalPoints)),
        remainingPoints: Math.max(0, Math.floor(p.remainingPoints)),
        totalQuota: Math.max(1, Math.floor(p.totalQuota)),
        remainingQuota: Math.max(0, Math.floor(p.remainingQuota)),
        claimedBy,
        createdAt: Math.floor(p.createdAt),
        expiresAt: Math.floor(p.expiresAt),
      };
    }
  }

  return { dana, poin };
}

export function serializePersistedDropsSection(
  dana: ActiveDanaKaget | null,
  poin: ActivePoinKaget | null,
): Prisma.InputJsonValue | null {
  if (!dana && !poin) return null;

  const danaClaimed: Record<string, string> = {};
  if (dana) {
    for (const [jid, amt] of dana.claimedBy.entries()) {
      danaClaimed[jid] = amt.toString();
    }
  }

  const poinClaimed: Record<string, number> = {};
  if (poin) {
    for (const [jid, pts] of poin.claimedBy.entries()) {
      poinClaimed[jid] = pts;
    }
  }

  return {
    dana: dana
      ? {
          creatorJid: dana.creatorJid,
          totalAmount: dana.totalAmount.toString(),
          remainingAmount: dana.remainingAmount.toString(),
          totalQuota: dana.totalQuota,
          remainingQuota: dana.remainingQuota,
          claimedBy: danaClaimed,
          createdAt: dana.createdAt,
          expiresAt: dana.expiresAt,
        }
      : null,
    poin: poin
      ? {
          creatorJid: poin.creatorJid,
          totalPoints: poin.totalPoints,
          remainingPoints: poin.remainingPoints,
          totalQuota: poin.totalQuota,
          remainingQuota: poin.remainingQuota,
          claimedBy: poinClaimed,
          createdAt: poin.createdAt,
          expiresAt: poin.expiresAt,
        }
      : null,
  };
}
