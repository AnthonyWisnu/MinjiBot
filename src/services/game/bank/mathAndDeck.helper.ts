import {
  type DeckSnapshot,
  loadPersistedDeckSnapshots,
  savePersistedDeckSnapshots,
} from "./deckPersistence.helper";

export { resolveDefaultDeckPersistPath } from "./deckPersistence.helper";

export interface Question {
  prompt: string;
  answers: string[];
  familySlots?: { text: string; aliases: string[] }[];
  reason?: string;
}

const MAX_TRACKED_DECKS = 5000;
const DECK_FLUSH_DELAY_MS = 1000;

/**
 * Mengatur giliran soal per `(groupJid, gameType)` memakai Fisher-Yates shuffle
 * sehingga soal tidak berulang sebelum seluruh dek soal pada grup itu habis terpakai.
 */
export class ShuffleDeckManager {
  private readonly decks: Map<string, DeckSnapshot>;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly persistFilePath?: string) {
    this.decks = persistFilePath
      ? loadPersistedDeckSnapshots(persistFilePath)
      : new Map<string, DeckSnapshot>();
  }

  flush(): void {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    if (!this.persistFilePath) return;
    savePersistedDeckSnapshots(this.persistFilePath, this.decks);
  }

  private schedulePersist(): void {
    if (!this.persistFilePath || this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      if (this.persistFilePath) {
        savePersistedDeckSnapshots(this.persistFilePath, this.decks);
      }
    }, DECK_FLUSH_DELAY_MS);
    if (typeof this.flushTimer.unref === "function") {
      this.flushTimer.unref();
    }
  }

  draw<T>(deckKey: string, items: readonly T[]): T {
    if (items.length === 0) {
      throw new Error("Data game belum tersedia.");
    }

    let deck = this.decks.get(deckKey);
    if (deck?.length !== items.length || deck.queue.length === 0) {
      const indices = Array.from({ length: items.length }, (_, idx) => idx);
      for (let i = indices.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const current = indices[i];
        const swapWith = indices[j];
        if (current !== undefined && swapWith !== undefined) {
          indices[i] = swapWith;
          indices[j] = current;
        }
      }

      if (indices.length > 1 && deck?.lastIndex !== undefined && indices[indices.length - 1] === deck.lastIndex) {
        const lastIdx = indices.length - 1;
        const tmp = indices[0];
        const endVal = indices[lastIdx];
        if (tmp !== undefined && endVal !== undefined) {
          indices[0] = endVal;
          indices[lastIdx] = tmp;
        }
      }

      if (this.decks.size >= MAX_TRACKED_DECKS && !this.decks.has(deckKey)) {
        const oldestKey = this.decks.keys().next().value;
        if (oldestKey !== undefined) this.decks.delete(oldestKey);
      }

      deck = { length: items.length, queue: indices, lastIndex: deck?.lastIndex };
      this.decks.set(deckKey, deck);
    }

    const pickedIndex = deck.queue.pop() ?? 0;
    deck.lastIndex = pickedIndex;
    const item = items[pickedIndex];
    if (!item) throw new Error("Data game tidak ditemukan pada indeks dek.");
    this.schedulePersist();
    return item;
  }
}

export function generateMixedMtkQuestion(): Question {
  const modeRoll = Math.random();

  if (modeRoll < 0.22) {
    const a = Math.floor(Math.random() * 140) + 15;
    const b = Math.floor(Math.random() * 90) + 12;
    return { prompt: `Berapa hasil dari: ${String(a)} + ${String(b)} ?`, answers: [String(a + b)] };
  }

  if (modeRoll < 0.44) {
    const a = Math.floor(Math.random() * 160) + 45;
    const b = Math.floor(Math.random() * (a - 12)) + 10;
    return { prompt: `Berapa hasil dari: ${String(a)} - ${String(b)} ?`, answers: [String(a - b)] };
  }

  if (modeRoll < 0.68) {
    const a = Math.floor(Math.random() * 17) + 3;
    const b = Math.floor(Math.random() * 14) + 2;
    return { prompt: `Berapa hasil dari: ${String(a)} x ${String(b)} ?`, answers: [String(a * b)] };
  }

  if (modeRoll < 0.85) {
    const divisor = Math.floor(Math.random() * 14) + 2;
    const quotient = Math.floor(Math.random() * 18) + 3;
    return {
      prompt: `Berapa hasil dari: ${String(divisor * quotient)} : ${String(divisor)} ?`,
      answers: [String(quotient)],
    };
  }

  const a = Math.floor(Math.random() * 11) + 2;
  const b = Math.floor(Math.random() * 9) + 2;
  const product = a * b;
  if (Math.random() < 0.55) {
    const c = Math.floor(Math.random() * 35) + 5;
    return {
      prompt: `Berapa hasil dari: (${String(a)} x ${String(b)}) + ${String(c)} ?`,
      answers: [String(product + c)],
    };
  }

  const c = Math.floor(Math.random() * Math.max(2, product - 3)) + 2;
  return {
    prompt: `Berapa hasil dari: (${String(a)} x ${String(b)}) - ${String(c)} ?`,
    answers: [String(product - c)],
  };
}
