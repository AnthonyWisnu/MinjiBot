import type { MemberRank } from "../member/rank.service";
import { CAREER_SHIFT_COOLDOWN_MS, STARTUP_DIVIDEND_COOLDOWN_MS } from "./cooldownCatalog";

export { CAREER_SHIFT_COOLDOWN_MS, STARTUP_DIVIDEND_COOLDOWN_MS };

export type InsuranceType = "brankas" | "bpjs" | "pengacara";

export interface CareerSpec {
  id: string;
  title: string;
  minLevel: number;
  basePay: bigint;
  baseXp: number;
  basePoints: number;
  promoteCostPerLevel: bigint;
}

export const CAREER_CATALOG: readonly CareerSpec[] = [
  {
    id: "kurir",
    title: "Kurir Paket Express",
    minLevel: 1,
    basePay: 60_000n,
    baseXp: 150,
    basePoints: 12,
    promoteCostPerLevel: 100_000n,
  },
  {
    id: "barista",
    title: "Barista Kopi Specialty",
    minLevel: 12,
    basePay: 110_000n,
    baseXp: 210,
    basePoints: 16,
    promoteCostPerLevel: 180_000n,
  },
  {
    id: "programmer",
    title: "Senior Fullstack Engineer",
    minLevel: 30,
    basePay: 200_000n,
    baseXp: 290,
    basePoints: 22,
    promoteCostPerLevel: 320_000n,
  },
  {
    id: "dokter",
    title: "Dokter Spesialis Bedah",
    minLevel: 60,
    basePay: 350_000n,
    baseXp: 400,
    basePoints: 28,
    promoteCostPerLevel: 550_000n,
  },
  {
    id: "pilot",
    title: "Kapten Pilot Internasional",
    minLevel: 100,
    basePay: 600_000n,
    baseXp: 530,
    basePoints: 36,
    promoteCostPerLevel: 950_000n,
  },
  {
    id: "ceo",
    title: "CEO Perusahaan Unicorn",
    minLevel: 110,
    basePay: 950_000n,
    baseXp: 680,
    basePoints: 45,
    promoteCostPerLevel: 1_500_000n,
  },
  {
    id: "menteri",
    title: "Menteri Ekonomi Grup",
    minLevel: 150,
    basePay: 1_450_000n,
    baseXp: 850,
    basePoints: 55,
    promoteCostPerLevel: 2_300_000n,
  },
  {
    id: "konglomerat",
    title: "Konglomerat Multinasional",
    minLevel: 200,
    basePay: 2_200_000n,
    baseXp: 1_050,
    basePoints: 70,
    promoteCostPerLevel: 3_500_000n,
  },
] as const;

export const CAREER_MAP = new Map<string, CareerSpec>(
  CAREER_CATALOG.map((c) => [c.id, c]),
);

export const CAREER_MAX_LEVEL = 5;
export const CAREER_DAILY_SHIFT_CAP = 4;
export const CAREER_SHIFTS_PER_PROMOTION_STEP = 3;

export function getRequiredShiftsForPromotion(currentCareerLevel: number): number {
  return Math.max(1, currentCareerLevel) * CAREER_SHIFTS_PER_PROMOTION_STEP;
}

export const STARTUP_MIN_PLAYER_LEVEL = 30;
export const STARTUP_CREATE_COST = 4_000_000n;
export const STARTUP_RECRUIT_COST = 400_000n;
export const STARTUP_SALARY_PER_EMPLOYEE = 30_000n;
export const STARTUP_MAX_LEVEL = 6;
export const STARTUP_DIVIDEND_MAX_CYCLES = 4;
export const STARTUP_CORPORATE_TAX_PERCENT = 10;

const STARTUP_LEVEL_COSTS: readonly bigint[] = [
  4_000_000n,
  6_000_000n,
  8_000_000n,
  10_000_000n,
  12_000_000n,
  15_000_000n,
];

const STARTUP_BASE_DIVIDEND_BY_LEVEL: readonly bigint[] = [
  225_000n,
  480_000n,
  820_000n,
  1_220_000n,
  1_680_000n,
  2_150_000n,
];

export function getStartupUpgradeCost(currentLevel: number): bigint {
  return STARTUP_LEVEL_COSTS[currentLevel] ?? STARTUP_LEVEL_COSTS[STARTUP_LEVEL_COSTS.length - 1] ?? 15_000_000n;
}

export function getStartupMaxEmployees(level: number): number {
  return level * 5;
}

export function getStartupValuation(level: number, employees: number): bigint {
  let cap = 0n;
  for (let i = 0; i < Math.min(level, STARTUP_LEVEL_COSTS.length); i += 1) {
    cap += STARTUP_LEVEL_COSTS[i] ?? 0n;
  }
  return cap + STARTUP_RECRUIT_COST * BigInt(employees);
}

export function getStartupDividendPayout(level: number, employees: number): bigint {
  const safeLv = Math.max(1, Math.min(STARTUP_MAX_LEVEL, Math.floor(level)));
  const baseByLevel = STARTUP_BASE_DIVIDEND_BY_LEVEL[safeLv - 1] ?? 225_000n;
  const gross = baseByLevel + 75_000n * BigInt(employees);
  const salary = STARTUP_SALARY_PER_EMPLOYEE * BigInt(employees);
  return gross > salary ? gross - salary : 0n;
}

export const PINJOL_MAX_BY_RANK: Record<MemberRank, bigint> = {
  Warrior: 5_000_000n,
  Elite: 12_000_000n,
  Master: 30_000_000n,
  Grandmaster: 75_000_000n,
  Epic: 180_000_000n,
  Legend: 400_000_000n,
  Mythic: 800_000_000n,
  "Mythical Honor": 1_000_000_000n,
  "Mythical Glory": 1_250_000_000n,
  "Immortal [MAX]": 1_500_000_000n,
};

export const PINJOL_MIN_AMOUNT = 1_000_000n;
export const PINJOL_INTEREST_PERCENT = 15;
export const PINJOL_DUE_MS = 48 * 60 * 60 * 1000;
export const PINJOL_LATE_FEE_DAILY_PCT = 2;
export const PINJOL_LATE_FEE_MAX_PCT = 50;
export const PINJOL_COLLATERAL_MIN_CAREER_LEVEL = 2;

export interface InsuranceSpec {
  id: InsuranceType;
  name: string;
  price: bigint;
  durationMs: number;
  benefit: string;
}

export const INSURANCE_CATALOG: readonly InsuranceSpec[] = [
  {
    id: "brankas",
    name: "Asuransi Brankas Anti-Maling",
    price: 5_000_000n,
    durationMs: 24 * 60 * 60 * 1000,
    benefit: "Kebal dari aksi .maling, .pajak @anggota, dan .serang selama 24 jam",
  },
  {
    id: "bpjs",
    name: "BPJS Sultan VIP",
    price: 3_500_000n,
    durationMs: 24 * 60 * 60 * 1000,
    benefit: "Kebal masuk UGD (.serang/.burubounty/.russian) & keluar UGD gratis via .bebasugd",
  },
  {
    id: "pengacara",
    name: "Pengacara Elit 24 Jam",
    price: 8_000_000n,
    durationMs: 24 * 60 * 60 * 1000,
    benefit: "Bebas penjara gratis via *.bebaspenjara* & diskon denda OTT KPK 35%",
  },
] as const;

export const INSURANCE_MAP = new Map<InsuranceType, InsuranceSpec>(
  INSURANCE_CATALOG.map((item) => [item.id, item]),
);

export const JAIL_BASE_BAIL_COST = 2_000_000n;
export const JAIL_BAIL_RATE_PER_MINUTE = 250_000n;
export const UGD_BASE_RELEASE_COST = 1_000_000n;
export const UGD_RELEASE_RATE_PER_MINUTE = 150_000n;
export const BAIL_RATE_PER_MINUTE = JAIL_BAIL_RATE_PER_MINUTE;
export const MIN_DYNAMIC_BAIL_COST = JAIL_BASE_BAIL_COST;

/**
 * Biaya jaminan keluar penjara tanpa Pengacara: Rp 2.000.000 dasar + Rp 250.000/menit sisa.
 */
export function computeJailBailCost(remainingMs: number): bigint {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
    return JAIL_BASE_BAIL_COST;
  }
  const minutes = Math.max(1, Math.ceil(remainingMs / 60_000));
  return JAIL_BASE_BAIL_COST + BigInt(minutes) * JAIL_BAIL_RATE_PER_MINUTE;
}

/**
 * Biaya rawat VIP keluar UGD tanpa BPJS: Rp 1.000.000 dasar + Rp 150.000/menit sisa.
 */
export function computeUgdReleaseCost(remainingMs: number): bigint {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
    return UGD_BASE_RELEASE_COST;
  }
  const minutes = Math.max(1, Math.ceil(remainingMs / 60_000));
  return UGD_BASE_RELEASE_COST + BigInt(minutes) * UGD_RELEASE_RATE_PER_MINUTE;
}

/**
 * Alias kompatibilitas untuk perhitungan biaya jaminan penjara dinamis.
 */
export function computeDynamicBailCost(remainingMs: number): bigint {
  return computeJailBailCost(remainingMs);
}

export const PRESTIGE_MAX_LEVEL = 3;
export const PRESTIGE_MIN_PLAYER_LEVEL = 100;
export const PRESTIGE_BASE_COST = 15_000_000n;
export const PRESTIGE_BONUS_PERCENT_PER_STAR = 2;
export const PRESTIGE_REWARD_LIMIT = 5;
export const PRESTIGE_REWARD_POINTS = 250;

export function getPrestigeCost(currentPrestige: number): bigint {
  return PRESTIGE_BASE_COST * BigInt(currentPrestige + 1);
}

export function applyPrestigeMoneyBoost(baseAmount: bigint, _prestige: number): bigint {
  return baseAmount;
}

export function applyPrestigeXpBoost(baseXp: number, prestige: number): number {
  if (prestige <= 0 || baseXp <= 0) return baseXp;
  return Math.round(baseXp * (1 + (prestige * PRESTIGE_BONUS_PERCENT_PER_STAR) / 100));
}
