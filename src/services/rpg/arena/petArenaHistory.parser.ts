import type { PetArenaHistoryState, PetArenaPairUsage } from "../state/rpgState.types";

export const PET_ARENA_MAX_STORED_PAIRS = 25;

function parseBigIntString(value: unknown): string {
  return typeof value === "string" && /^\d+$/.test(value) ? value : "0";
}

export function createEmptyPetArenaHistory(): PetArenaHistoryState {
  return { dateKey: "", totalLoss: "0", pairs: {} };
}

export function parsePetArenaHistory(raw: unknown): PetArenaHistoryState {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return createEmptyPetArenaHistory();
  }
  const obj = raw as Record<string, unknown>;
  const dateKey = typeof obj.dateKey === "string" ? obj.dateKey.slice(0, 16) : "";
  const totalLoss = parseBigIntString(obj.totalLoss);
  const pairs: Record<string, PetArenaPairUsage> = {};

  if (obj.pairs && typeof obj.pairs === "object" && !Array.isArray(obj.pairs)) {
    const entries = Object.entries(obj.pairs as Record<string, unknown>);
    for (const [jid, val] of entries.slice(0, PET_ARENA_MAX_STORED_PAIRS)) {
      if (!val || typeof val !== "object" || Array.isArray(val)) continue;
      const rec = val as Record<string, unknown>;
      const lastAt =
        typeof rec.lastAt === "number" && Number.isFinite(rec.lastAt) && rec.lastAt > 0
          ? Math.floor(rec.lastAt)
          : 0;
      const count =
        typeof rec.count === "number" && Number.isInteger(rec.count) && rec.count > 0
          ? rec.count
          : 0;
      pairs[jid] = {
        dateKey: typeof rec.dateKey === "string" ? rec.dateKey.slice(0, 16) : "",
        count,
        betTotal: parseBigIntString(rec.betTotal),
        lastAt,
      };
    }
  }

  return { dateKey, totalLoss, pairs };
}

export function hasPetArenaHistoryData(history: PetArenaHistoryState | undefined): boolean {
  if (!history) return false;
  return (
    history.totalLoss !== "0" ||
    Object.keys(history.pairs).length > 0
  );
}
