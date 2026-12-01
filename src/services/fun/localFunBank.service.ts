import { randomInt } from "node:crypto";

import {
  LOCAL_FUN_BANKS_PART_A,
  type LocalFunCategory,
  type LocalFunCategoryMeta,
} from "./localFunBankA.catalog";
import { LOCAL_FUN_BANKS_PART_B } from "./localFunBankB.catalog";

export type { LocalFunCategory, LocalFunCategoryMeta };

export const LOCAL_FUN_BANKS: Record<LocalFunCategory, LocalFunCategoryMeta> = {
  ...LOCAL_FUN_BANKS_PART_A,
  ...LOCAL_FUN_BANKS_PART_B,
};

export class LocalFunBankService {
  pickRandom(category: LocalFunCategory, indexOverride?: number): { title: string; text: string } {
    const bank = LOCAL_FUN_BANKS[category];
    const len = bank.entries.length;
    const idx =
      indexOverride !== undefined
        ? Math.abs(Math.floor(indexOverride)) % len
        : randomInt(0, len);
    const text = bank.entries[idx] ?? bank.entries[0] ?? "";
    return {
      title: bank.title,
      text,
    };
  }
}

export const localFunBankService = new LocalFunBankService();
