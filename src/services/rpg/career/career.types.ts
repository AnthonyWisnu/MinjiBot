import type { ProfileThemeId } from "../../member/profileThemes";
import type { MemberRank } from "../../member/rank.service";
import type { CareerSpec, InsuranceSpec } from "../careerPrestigeCatalog";

export interface CareerOverview {
  current: {
    spec: CareerSpec;
    level: number;
    shiftsDone: number;
    shiftCooldownMs: number;
    nextPromoteCost: bigint | null;
    requiredShiftsForPromote?: number | null;
  } | null;
  playerLevel: number;
  prestige: number;
  catalog: readonly CareerSpec[];
}

export interface CareerShiftResult {
  spec: CareerSpec;
  careerLevel: number;
  moneyEarned: bigint;
  xpEarned: number;
  pointsEarned: number;
  debtSeized: bigint;
  remainingDebt: bigint;
  currentMoney: bigint;
}

export interface StartupOverview {
  startup: {
    name: string;
    level: number;
    employees: number;
    maxEmployees: number;
    valuation: bigint;
    dividendPayout: bigint;
    dividendCooldownMs: number;
    pendingCycles?: number;
    nextUpgradeCost: bigint | null;
  } | null;
  moneyBalance: bigint;
}

export interface StartupDividendResult {
  startupName: string;
  level: number;
  employees: number;
  cyclesClaimed?: number;
  dividendGross: bigint;
  corporateTax?: bigint;
  dividendNet?: bigint;
  xpEarned: number;
  debtSeized: bigint;
  remainingDebt: bigint;
  currentMoney: bigint;
}

export interface LoanOverview {
  active: boolean;
  principal: bigint;
  interest: bigint;
  lateFee?: bigint;
  overdueDays?: number;
  totalDue: bigint;
  overdue: boolean;
  remainingMs: number;
  rank: MemberRank;
  maxBorrowLimit: bigint;
  moneyBalance: bigint;
  bankBalance?: bigint;
}

export interface LoanActionResult {
  action: "borrow" | "repay";
  amount: bigint;
  bankPaid?: bigint;
  walletPaid?: bigint;
  totalDebtRemaining: bigint;
  dueAt: number;
  currentMoney: bigint;
  currentBank?: bigint;
}

export interface InsuranceOverview {
  items: { spec: InsuranceSpec; remainingMs: number }[];
  jailRemainingMs: number;
  ugdRemainingMs: number;
  moneyBalance: bigint;
}

export interface ReleaseStatusResult {
  kind: "jail" | "ugd";
  coveredByInsurance: boolean;
  costPaid: bigint;
  walletPaid: bigint;
  bankPaid: bigint;
  currentMoney: bigint;
  currentBank: bigint;
}

export interface PrestigeOverview {
  prestige: number;
  maxPrestige: number;
  currentBoostPercent: number;
  playerLevel: number;
  minLevelRequired: number;
  nextCost: bigint | null;
  moneyBalance: bigint;
}

export interface RebirthResult {
  newPrestige: number;
  newBoostPercent: number;
  costPaid: bigint;
  limitBonus: number;
  pointsBonus: number;
  currentMoney: bigint;
  currentLimit: number;
}

export interface TopPrestigeEntry {
  userJid: string;
  prestige: number;
  level: number;
  netCash: bigint;
}

export interface TopStartupEntry {
  userJid: string;
  startupName: string;
  level: number;
  employees: number;
  valuation: bigint;
}

export interface AssetSummary {
  userJid: string;
  customTitle: string | null;
  rank: MemberRank;
  level: number;
  prestige: number;
  moneyBalance: bigint;
  bankBalance: bigint;
  depositoValue: bigint;
  stocksValue: bigint;
  cryptoValue: bigint;
  propertyValue: bigint;
  startupName: string | null;
  startupValuation: bigint;
  inventoryValue?: bigint;
  loanDebt: bigint;
  pendingWealthTax?: bigint;
  grossAssets: bigint;
  netWorth: bigint;
  wealthPosition: number;
  profileTheme: ProfileThemeId;
  featuredPet: { id: string; label: string; level: number; power: number } | null;
}
