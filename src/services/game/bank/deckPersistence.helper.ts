import fs from "node:fs";
import path from "node:path";

export interface DeckSnapshot {
  length: number;
  queue: number[];
  lastIndex?: number;
}

export function resolveDefaultDeckPersistPath(fileName: string): string | undefined {
  if (process.env.NODE_ENV === "test") {
    return undefined;
  }
  const trimmed = process.env.TEMP_DIR?.trim();
  const baseDir = trimmed && trimmed.length > 0 ? trimmed : "./temp";
  return path.resolve(baseDir, fileName);
}

export function loadPersistedDeckSnapshots(filePath: string): Map<string, DeckSnapshot> {
  const result = new Map<string, DeckSnapshot>();
  try {
    if (!fs.existsSync(filePath)) {
      return result;
    }
    const raw = JSON.parse(fs.readFileSync(filePath, "utf-8")) as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return result;
    }

    for (const [key, entry] of Object.entries(raw as Record<string, unknown>)) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const rec = entry as Record<string, unknown>;
      const len = typeof rec.length === "number" && Number.isInteger(rec.length) ? rec.length : 0;
      if (len <= 0 || !Array.isArray(rec.queue)) continue;

      const cleanQueue = rec.queue.filter(
        (idx): idx is number =>
          typeof idx === "number" && Number.isInteger(idx) && idx >= 0 && idx < len,
      );
      const lastIndex =
        typeof rec.lastIndex === "number" &&
        Number.isInteger(rec.lastIndex) &&
        rec.lastIndex >= 0 &&
        rec.lastIndex < len
          ? rec.lastIndex
          : undefined;

      result.set(key, {
        length: len,
        queue: cleanQueue,
        ...(lastIndex !== undefined ? { lastIndex } : {}),
      });
    }
  } catch {
    return new Map<string, DeckSnapshot>();
  }
  return result;
}

export function savePersistedDeckSnapshots(
  filePath: string,
  decks: ReadonlyMap<string, DeckSnapshot>,
): void {
  try {
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    const payload: Record<string, DeckSnapshot> = {};
    for (const [key, snapshot] of decks.entries()) {
      payload[key] = snapshot;
    }
    const serialized = JSON.stringify(payload);
    const tmpPath = `${filePath}.tmp`;
    fs.writeFileSync(tmpPath, serialized, "utf-8");
    fs.renameSync(tmpPath, filePath);
  } catch {
    // Non-fatal: dek in-memory tetap berjalan walau disk I/O gagal
  }
}
