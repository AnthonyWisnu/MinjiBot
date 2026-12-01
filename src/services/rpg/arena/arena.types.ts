import type { PetEvolutionStage, PetType } from "../rpgState";

export type ColorWheelChoice = "merah" | "biru" | "hijau" | "emas";

export type CockfightSide = "merah" | "putih";

export type PointShopCrateKey = "common" | "uncommon" | "mythic";

export interface ActiveDanaKaget {
  groupJid: string;
  creatorJid: string;
  totalAmount: bigint;
  remainingAmount: bigint;
  totalQuota: number;
  remainingQuota: number;
  claimedBy: Map<string, bigint>;
  createdAt: number;
  expiresAt: number;
}

export interface ActivePoinKaget {
  groupJid: string;
  creatorJid: string;
  totalPoints: number;
  remainingPoints: number;
  totalQuota: number;
  remainingQuota: number;
  claimedBy: Map<string, number>;
  createdAt: number;
  expiresAt: number;
}

export interface DanaKagetClaimResult {
  creatorJid: string;
  amountWon: bigint;
  remainingAmount: bigint;
  remainingQuota: number;
  totalQuota: number;
  finished: boolean;
  xpGained: number;
  currentMoney: bigint;
}

export interface PoinKagetClaimResult {
  creatorJid: string;
  pointsWon: number;
  remainingPoints: number;
  remainingQuota: number;
  totalQuota: number;
  finished: boolean;
  xpGained: number;
  currentPoints: number;
}

export interface TraktirResult {
  totalSpent: bigint;
  shareEach: bigint;
  recipients: string[];
  xpGained: number;
  currentMoney: bigint;
}

export interface LotteryTicketEntry {
  userJid: string;
  number: number;
}

export interface GroupLotteryState {
  groupJid: string;
  roundNumber: number;
  jackpotPool: bigint;
  tickets: LotteryTicketEntry[];
  lastWinningNumber: number | null;
  lastWinners: string[];
  lastPayoutEach: bigint;
  lastOutcome: "jackpot" | "consolation" | "rollover" | null;
  lastDrawnAt?: number;
  seedFunded?: boolean;
}

export interface LotteryBuyResult {
  roundNumber: number;
  number: number;
  pricePaid: bigint;
  jackpotPool: bigint;
  userTicketCount: number;
  totalTickets: number;
  currentMoney: bigint;
}

export interface LotteryDrawResult {
  roundNumber: number;
  winningNumber: number;
  outcome: "jackpot" | "consolation" | "rollover";
  winners: { userJid: string; ticketNumber: number; payout: bigint }[];
  totalPaid: bigint;
  nextJackpotPool: bigint;
  xpGained?: number;
}

export interface RaceResult {
  kind: "kuda" | "siput";
  pickedLane: number;
  winnerLane: number;
  won: boolean;
  bet: bigint;
  netDelta: bigint;
  xpGained: number;
  lanes: { lane: number; name: string; progress: number }[];
  currentMoney: bigint;
}

export interface CockfightResult {
  pickedSide: CockfightSide;
  winnerSide: CockfightSide;
  won: boolean;
  bet: bigint;
  netDelta: bigint;
  xpGained: number;
  story: string;
  currentMoney: bigint;
}

export interface ColorWheelResult {
  pickedColor: ColorWheelChoice;
  landedColor: ColorWheelChoice;
  won: boolean;
  isJackpotGold: boolean;
  bet: bigint;
  netDelta: bigint;
  xpGained: number;
  currentMoney: bigint;
}

export interface PendingPointDuel {
  groupJid: string;
  challengerJid: string;
  opponentJid: string;
  betPoints: number;
  expiresAt: number;
}

export interface PointDuelResolution {
  challengerJid: string;
  opponentJid: string;
  winnerJid: string;
  loserJid: string;
  challengerRoll: number;
  opponentRoll: number;
  betPoints: number;
  winnerPoints: number;
  loserPoints: number;
  winnerXp: number;
  loserXp: number;
}

export interface PetArenaFighterSummary {
  id: PetType;
  label: string;
  level: number;
  stage?: PetEvolutionStage;
  basePower?: number;
  tierBonus?: number;
  roll?: number;
  power: number;
}

export interface PendingPetArenaChallenge {
  groupJid: string;
  challengerJid: string;
  opponentJid: string;
  challengerPet: PetArenaFighterSummary;
  opponentPet: PetArenaFighterSummary;
  bet: bigint;
  expiresAt: number;
}

export interface PetArenaResult {
  challengerJid: string;
  opponentJid: string;
  challengerPet: PetArenaFighterSummary;
  opponentPet: PetArenaFighterSummary;
  winnerJid: string;
  loserJid: string;
  bet: bigint;
  winnerXpGained?: number;
  winnerPetExpGained: number;
  winnerPetLeveledUp: boolean;
  winnerPetNewLevel: number;
  winnerMoney: bigint;
  loserMoney: bigint;
}

export interface BuyXpResult {
  pointsSpent: number;
  xpGained: number;
  currentPoints: number;
  currentXp: number;
}

export interface BuyCratePointResult {
  crate: PointShopCrateKey;
  quantity: number;
  pointsSpent: number;
  currentPoints: number;
  ownedCrates: number;
}

export interface SedekahRecipientEntry {
  userJid: string;
  amount: bigint;
}

export interface SedekahResult {
  amountDonated: bigint;
  distributedTotal: bigint;
  recipients: SedekahRecipientEntry[];
  usedSmallGroupFallback: boolean;
  xpGained: number;
  totalDonatedAllTime: bigint;
  currentMoney: bigint;
  treasuryBalance: bigint;
}
