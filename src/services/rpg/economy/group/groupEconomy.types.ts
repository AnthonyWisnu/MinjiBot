import type { ActiveGroupXpEvent } from "../../../group/groupXpEvent.cache";
import type { ProfileThemeId, ProfileThemeSpec } from "../../../member/profileThemes";

export interface GroupEconomyReport {
  groupJid: string;
  treasuryBalance: bigint;
  totalMembers: number;
  activeMembers7d: number;
  totalWallet: bigint;
  totalBank: bigint;
  totalDeposito: bigint;
  totalClanTreasury: bigint;
  totalMoneySupply: bigint;
  totalLoanDebt: bigint;
  totalPoints: number;
  totalLimits: number;
  averageWealth: bigint;
  medianWealth: bigint;
  top3Holders: { userJid: string; wealth: bigint }[];
  top3ConcentrationPercent: number;
  inflow24h: bigint;
  outflow24h: bigint;
  netFlow24h: bigint;
  txCount24h: number;
  healthStatus: string;
  recommendations: string[];
  activeXpEvent: ActiveGroupXpEvent | null;
}

export interface ProfileThemesOverview {
  activeTheme: ProfileThemeId;
  ownedThemes: ProfileThemeId[];
  moneyBalance: bigint;
  items: {
    spec: ProfileThemeSpec;
    owned: boolean;
    equipped: boolean;
  }[];
}

export interface BuyThemeResult {
  spec: ProfileThemeSpec;
  pricePaid: bigint;
  currentMoney: bigint;
}

export interface EquipThemeResult {
  spec: ProfileThemeSpec;
}
