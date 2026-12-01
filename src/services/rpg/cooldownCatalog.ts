/**
 * Pusat Single Source of Truth untuk seluruh durasi cooldown & timer fitur MinjiBot.
 * Semua modul mengimpor dari sini untuk mencegah angka duplikat atau tidak sinkron dengan `.cooldown`.
 */

const SEC = 1_000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

// 1. Kerja, Ekonomi & Kriminal Dasar (min 1 jam untuk job/farming)
export const RPG_COOLDOWNS_MS: Record<string, number> = {
  mulung: 60 * MIN, // 1 jam
  kerja: 60 * MIN, // 1 jam
  ojek: 60 * MIN, // 1 jam
  nambang: 60 * MIN, // 1 jam
  berburu: 60 * MIN, // 1 jam
  mancing: 60 * MIN, // 1 jam
  korupsi: 90 * MIN, // 1,5 jam
  megakorupsi: 6 * HOUR, // 6 jam
  pajak: 3 * HOUR, // 3 jam
  maling: 2 * HOUR, // 2 jam
  bansos: 18 * HOUR, // 18 jam
  casino: 15 * SEC,
};

export const GLOBAL_BOSS_RECOVERY_MS = 12 * MIN;

// 2. Petualangan & Solo RPG (min 1 jam, CD per boss 3-16 jam + recovery global 12m)
export const INFINITE_RPG_COOLDOWNS_MS: Record<string, number> = {
  adventure: 60 * MIN, // 1 jam
  nebang: 60 * MIN, // 1 jam
  berkebon: 60 * MIN, // 1 jam
  fight_kucing: 3 * HOUR, // 3 jam (Tier 1)
  fight_kyubi: 4 * HOUR, // 4 jam (Tier 2)
  fight_centaur: 5 * HOUR, // 5 jam (Tier 3)
  fight_griffin: 6 * HOUR, // 6 jam (Tier 4)
  fight_naga: 7 * HOUR, // 7 jam (Tier 5)
  fight_phonix: 8 * HOUR, // 8 jam (Tier 6)
  fight_titan: 9 * HOUR, // 9 jam (Tier 7)
  fight_monarch: 10 * HOUR, // 10 jam (Tier 8)
  fight_overlord: 12 * HOUR, // 12 jam (Tier 9)
  fight_chrono_warden: 14 * HOUR, // 14 jam (Tier 10)
  fight_celestial_sovereign: 16 * HOUR, // 16 jam (Tier 11)
};

// 3. Pet & Ekspedisi (3x)
export const PET_EXPEDITION_DURATION_MS = 90 * MIN; // sebelumnya 30m

// 4. Karir, Startup & Properti (3x)
export const CAREER_SHIFT_COOLDOWN_MS = 3 * HOUR; // sebelumnya 1j
export const STARTUP_DIVIDEND_COOLDOWN_MS = 18 * HOUR; // sebelumnya 6j
export const STOCK_DIVIDEND_COOLDOWN_MS = 7 * 24 * HOUR;
export const PROPERTY_MIN_HARVEST_MS = 60 * MIN; // sebelumnya 20m

// 5. Interaksi Grup & PvP (3x)
export const BUSINESS_COOLDOWN_MS = 3 * HOUR; // sebelumnya 1j
export const ATTACK_COOLDOWN_MS = 90 * MIN; // sebelumnya 30m
export const DUNGEON_COOLDOWN_MS = 2 * HOUR; // sebelumnya 40m

// 6. World Boss Raid & Bounty
export const WORLD_BOSS_ATTACK_COOLDOWN_MS = 60 * MIN; // 1 jam per serangan
export const WORLD_BOSS_RESPAWN_COOLDOWN_MS = 3 * HOUR; // sebelumnya 1j
export const BOUNTY_HUNT_COOLDOWN_MS = 60 * MIN; // sebelumnya 20m

// 7. Arena Taruhan & Sedekah (3x)
export const ARENA_COOLDOWN_MS = 15 * SEC;
export const PET_ARENA_COOLDOWN_MS = 12 * MIN; // sebelumnya 4m
export const SEDEKAH_COOLDOWN_MS = 60 * MIN; // sebelumnya 20m
export const RUSSIAN_ROULETTE_COOLDOWN_MS = 3 * MIN;
export const WAR_SESSION_COOLDOWN_MS = 10 * MIN;

// 8. Politik & Geng (3x)
export const BUDGET_COOLDOWN_MS = 36 * HOUR; // sebelumnya 12j
export const COUP_GROUP_COOLDOWN_MS = 18 * HOUR; // sebelumnya 6j
export const CLAN_BUFF_COOLDOWN_MS = 3 * HOUR; // sebelumnya 1j
export const CLAN_WAR_COOLDOWN_MS = 90 * MIN; // sebelumnya 30m

// 9. Klaim Periodik (Kalender tetap)
export const WEEKLY_COOLDOWN_MS = 7 * DAY;
export const MONTHLY_COOLDOWN_MS = 30 * DAY;

// 10. Asmara NPC, AI, Menfess & Status Grup (3x)
export const NPC_ROLL_COOLDOWN_MS = 15 * MIN; // sebelumnya 5m
export const NPC_DATE_COOLDOWN_MS = 6 * HOUR; // sebelumnya 2j
export const AI_COOLDOWN_MS = 45 * SEC; // sebelumnya 15d
export const MENFESS_COOLDOWN_MS = 15 * MIN; // sebelumnya 5m
export const GROUP_STATUS_COOLDOWN_MS = 90 * SEC; // sebelumnya 30d

// 11. Lab Alkemis & Flash Event Cuaca Grup (Fase 3)
export const HOURGLASS_USE_COOLDOWN_MS = 18 * HOUR;
export const FLASH_WEATHER_DURATION_MS = 35 * MIN;
export const FLASH_WEATHER_MANUAL_DURATION_MS = 45 * MIN;
export const FLASH_WEATHER_MIN_INTERVAL_MS = 24 * HOUR;
export const FLASH_WEATHER_MAX_INTERVAL_MS = 48 * HOUR;
export const FLASH_WEATHER_MANUAL_COOLDOWN_MS = 24 * HOUR;
