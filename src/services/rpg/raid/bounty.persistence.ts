import { MAX_BOUNTIES_PER_GROUP } from "./raid.constants";
import type { Prisma } from "@prisma/client";
import type { BountyEntry } from "./raid.types";

export function parsePersistedBountiesSection(
  groupJid: string,
  raw: unknown,
): Map<string, BountyEntry> {
  const board = new Map<string, BountyEntry>();
  if (!Array.isArray(raw)) return board;
  for (const item of raw) {
    if (board.size >= MAX_BOUNTIES_PER_GROUP) break;
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const b = item as Record<string, unknown>;
    if (
      typeof b.targetJid === "string" &&
      b.targetJid.length > 0 &&
      typeof b.amount === "string" &&
      /^\d+$/.test(b.amount) &&
      typeof b.expiresAt === "number" &&
      Number.isFinite(b.expiresAt)
    ) {
      const amount = BigInt(b.amount);
      if (amount <= 0n) continue;
      const lastPosterJid = typeof b.lastPosterJid === "string" ? b.lastPosterJid : "";
      const parsedContributors: Record<string, string> = {};
      if (b.contributors && typeof b.contributors === "object" && !Array.isArray(b.contributors)) {
        for (const [k, v] of Object.entries(b.contributors as Record<string, unknown>)) {
          if (k.length > 0 && typeof v === "string" && /^\d+$/.test(v) && BigInt(v) > 0n) {
            parsedContributors[k] = v;
          }
        }
      }
      if (Object.keys(parsedContributors).length === 0 && lastPosterJid.length > 0) {
        parsedContributors[lastPosterJid] = amount.toString();
      }
      board.set(b.targetJid, {
        groupJid,
        targetJid: b.targetJid,
        amount,
        postersCount:
          typeof b.postersCount === "number" &&
          Number.isInteger(b.postersCount) &&
          b.postersCount > 0
            ? b.postersCount
            : 1,
        lastPosterJid,
        ...(Object.keys(parsedContributors).length > 0 ? { contributors: parsedContributors } : {}),
        createdAt:
          typeof b.createdAt === "number" && Number.isFinite(b.createdAt)
            ? Math.floor(b.createdAt)
            : 0,
        expiresAt: Math.floor(b.expiresAt),
      });
    }
  }
  return board;
}

export function serializePersistedBountiesSection(
  board: Map<string, BountyEntry> | undefined,
): Prisma.InputJsonValue {
  if (!board || board.size === 0) return [];
  return Array.from(board.values())
    .slice(0, MAX_BOUNTIES_PER_GROUP)
    .map((entry) => ({
      targetJid: entry.targetJid,
      amount: entry.amount.toString(),
      postersCount: entry.postersCount,
      lastPosterJid: entry.lastPosterJid,
      ...(entry.contributors ? { contributors: entry.contributors } : {}),
      createdAt: entry.createdAt,
      expiresAt: entry.expiresAt,
    }));
}
