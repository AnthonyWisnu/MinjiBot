import type { CrateType } from "../../rpgState";
import type { RpgJobType } from "./rpgEconomy.constants";

export interface JobRunResult {
  jobType: RpgJobType;
  title: string;
  story: string;
  isRare: boolean;
  moneyGained: bigint;
  xpGained: number;
  currentMoney: bigint;
}

export interface CorruptionResult {
  mega: boolean;
  success: boolean;
  story: string;
  amountDelta: bigint;
  xpGained: number;
  jailMinutes: number;
  crateGained?: CrateType | null;
  itemsGained?: { id: string; label: string; qty: number }[];
  perkNote?: string | null;
  lawyerDiscounted?: boolean;
  currentMoney: bigint;
  treasuryBalance: bigint;
}

export interface TaxResult {
  success: boolean;
  story: string;
  taxCollected: bigint;
  collectorShare: bigint;
  treasuryShare: bigint;
  failFinePaid?: bigint;
  collectorMoney: bigint;
  targetMoney: bigint;
  treasuryBalance: bigint;
}

export interface RobResult {
  success: boolean;
  story: string;
  amountMoved: bigint;
  treasuryShare: bigint;
  jailMinutes: number;
  thiefMoney: bigint;
  victimMoney: bigint;
}

export interface BansosResult {
  moneyGained: bigint;
  wasSkimmed: boolean;
  povertyBonus: boolean;
  currentMoney: bigint;
  treasuryBalance: bigint;
}

export interface CasinoResult {
  outcome: "win" | "jackpot" | "draw" | "lose";
  betAmount: bigint;
  netDelta: bigint;
  playerDice: [number, number];
  dealerDice: [number, number];
  xpGained: number;
  currentMoney: bigint;
}

export type CooldownCategory = "kerja" | "klaim" | "petualangan" | "kriminal" | "arena";

export interface CooldownEntry {
  key: string;
  label: string;
  category: CooldownCategory;
  durationMs: number;
  durationLabel?: string;
  remainingMs: number;
  unlocked?: boolean;
  relevant?: boolean;
  lockReason?: string;
}

export interface CooldownSummary {
  playerLevel?: number;
  jailedRemainingMs: number;
  ugdRemainingMs: number;
  expedition: {
    petLabel: string;
    zoneName: string;
    remainingMs: number;
    ready: boolean;
  } | null;
  farmSummary: {
    plantedCount: number;
    readyCount: number;
    nextReadyRemainingMs: number;
  } | null;
  entries: CooldownEntry[];
}

export interface TopWealthTaxMemberEntry {
  rank: number;
  userJid: string;
  wealthBefore: bigint;
  walletTax: bigint;
  bankTax: bigint;
  depositoTax: bigint;
  totalTax: bigint;
  pendingTaxAdded?: bigint;
  wealthAfter: bigint;
}

export interface TopWealthTaxResult {
  groupJid: string;
  percent: number;
  taxedMembers: TopWealthTaxMemberEntry[];
  totalCollected: bigint;
  treasuryBalance: bigint;
}
