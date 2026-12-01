import type { BossFightId } from "../rpgCatalog";

export const POTION_HEAL_AMOUNT = 40;

export const MIN_HP_FOR_COMBAT = 25;

export const MAX_OPEN_CRATE_BATCH = 10;

export const MAX_SHOP_QTY = 500;

export const MAX_PET_CARE_BATCH = 500;

export const MAX_DAILY_SHOP_CRATE_BUY = 5;

export const MAX_DAILY_SHOP_BERLIAN_BUY = 3;

export const MAX_DAILY_SHOP_BATUTEMPA_BUY = 1;

export function getBossCooldownKey(bossId: BossFightId): string {
  return `fight_${bossId}`;
}

export const ADVENTURE_ZONES = [
  "Hutan Kristal Abadi",
  "Reruntuhan Kerajaan Nusantara",
  "Lembah Naga Terlarang",
  "Gua Zamrud Selatan",
  "Pulau Harta Karun Emas",
  "Puncak Gunung Awan",
] as const;
