export const DANA_KAGET_MIN_AMOUNT = 500_000n;

export const DANA_KAGET_MAX_AMOUNT = 200_000_000n;

export const DANA_KAGET_MIN_QUOTA = 2;

export const DANA_KAGET_MAX_QUOTA = 30;

export const DANA_KAGET_TTL_MS = 30 * 60 * 1000;

export const POIN_KAGET_MIN_AMOUNT = 50;

export const POIN_KAGET_MAX_AMOUNT = 100_000;

export const TRAKTIR_MIN_AMOUNT = 500_000n;

export const TRAKTIR_MAX_AMOUNT = 200_000_000n;

export const TRAKTIR_MAX_RECIPIENTS = 10;

export const LOTTERY_TICKET_PRICE = 50_000n;

export const LOTTERY_BASE_SEED_POOL = 250_000n;

export const LOTTERY_DRAW_COOLDOWN_MS = 3 * 60 * 60 * 1000;

export const LOTTERY_MAX_TICKETS_PER_USER = 3;

export const ARENA_MIN_BET = 5_000n;

export const ARENA_MAX_BET = 15_000_000n;

export const POINT_DUEL_MIN_BET = 10;

export const POINT_DUEL_MAX_BET = 5_000;

export const POINT_DUEL_TTL_MS = 3 * 60 * 1000;

export const PET_ARENA_MIN_BET = 500_000n;

export const PET_ARENA_MAX_BET = 15_000_000n;

export const PET_ARENA_CHALLENGE_TTL_MS = 3 * 60 * 1000;

export const POINT_SHOP_XP_PER_POINT = 3;

export const POINT_SHOP_MIN_XP_POINTS = 10;

export const POINT_SHOP_MAX_XP_POINTS = 10_000;

export const POINT_SHOP_CRATE_PRICES: Record<"common" | "uncommon" | "mythic", number> = {
  common: 80,
  uncommon: 220,
  mythic: 600,
};

export const SEDEKAH_MIN_AMOUNT = 500_000n;

export const SEDEKAH_MAX_AMOUNT = 200_000_000n;

export const SEDEKAH_MAX_RECIPIENTS = 10;

export const MAX_ACTIVE_GROUPS = 100;

export const HORSE_NAMES = [
  "Kilat Merah",
  "Petir Hitam",
  "Badai Emas",
  "Topan Biru",
  "Pangeran Salju",
] as const;

export const SNAIL_NAMES = [
  "Turbo Lendir",
  "Siput Ngesot",
  "Keong Racun",
  "Rossi Cangkang",
  "Siput Nitro",
] as const;
