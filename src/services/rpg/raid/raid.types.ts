import type { CrateType, SkillKey } from "../rpgState";
import type { WorldBossSpec, FarmCropSpec, BlackMarketBuffSpec } from "./raid.catalog";

export interface ActiveWorldBoss {
  groupJid: string;
  spec: WorldBossSpec;
  currentHp: number;
  spawnedAt: number;
  expiresAt: number;
  damageByUser: Map<string, number>;
  hitsCount: number;
}

export interface DefeatedBossRecord {
  bossId?: string;
  bossName: string;
  maxHp: number;
  remainingHp?: number;
  outcome: "defeated" | "escaped";
  defeatedAt: number;
  finisherJid: string | null;
  rankings: { userJid: string; damage: number; sharePercent: number }[];
}

export interface AllTimeBossDamageEntry {
  userJid: string;
  totalDamage: number;
  bossKills: number;
  bossMvpCount: number;
}

export interface TopBossDamageResult {
  source: "active" | "last" | "alltime";
  isActive: boolean;
  bossName: string;
  outcome?: "defeated" | "escaped";
  currentHp: number;
  maxHp: number;
  activeBossPendingName: string | null;
  rankings: { userJid: string; damage: number; sharePercent: number }[];
  allTimeTop: AllTimeBossDamageEntry[];
}

export interface WorldBossInspectResult {
  spawned: boolean;
  boss: ActiveWorldBoss;
  topDamagers: { userJid: string; damage: number; sharePercent: number }[];
  remainingMs: number;
}

export interface WorldBossRewardDistribution {
  userJid: string;
  damage: number;
  sharePercent: number;
  moneyGained: bigint;
  xpGained: number;
  crateGained: CrateType | null;
  isMvp: boolean;
  isFinisher: boolean;
}

export interface WorldBossAttackResult {
  autoSpawned: boolean;
  bossName: string;
  damageDealt: number;
  isCrit: boolean;
  bossHpAfter: number;
  bossMaxHp: number;
  hpLost: number;
  hpAfter: number;
  hitMoneyGained: bigint;
  participationXp: number;
  defeated: boolean;
  distributions: WorldBossRewardDistribution[];
  totalPoolPaid: bigint;
}

export interface SkillOverviewResult {
  level: number;
  totalSkillPoints: number;
  spentSkillPoints: number;
  freeSkillPoints: number;
  skills: Record<SkillKey, number>;
  combatPower: number;
}

export interface SkillUpgradeResult {
  stat: SkillKey;
  statLabel: string;
  added: number;
  newStatValue: number;
  freeSkillPoints: number;
  combatPower: number;
}

export interface SkillResetResult {
  costPaid: bigint;
  refundedPoints: number;
  currentMoney: bigint;
}

export interface CommodityQuote {
  crop: FarmCropSpec;
  price: bigint;
  changePercent: number;
  trend: "NAIK" | "TURUN" | "STABIL";
}

export interface FarmOverviewResult {
  maxPlots: number;
  plots: {
    cropId: string;
    label: string;
    watered: boolean;
    ready: boolean;
    remainingMs: number;
  }[];
  harvest: {
    cropId: string;
    label: string;
    qty: number;
    unitPrice: bigint;
    subtotal: bigint;
  }[];
  estimatedSellTotal: bigint;
}

export interface PlantCropResult {
  crop: FarmCropSpec;
  plantedCount: number;
  totalCost: bigint;
  currentMoney: bigint;
  usedPlots: number;
  maxPlots: number;
}

export interface WaterFarmResult {
  wateredCount: number;
  xpGained: number;
}

export interface HarvestFarmResult {
  harvestedPlots: number;
  yielded: Record<string, number>;
  xpGained: number;
}

export interface SellHarvestResult {
  itemsSold: { cropId: string; label: string; qty: number; subtotal: bigint }[];
  baseTotal: bigint;
  chaBonusPercent: number;
  buffBonusPercent: number;
  marketTaxAmount: bigint;
  totalReceived: bigint;
  currentMoney: bigint;
}

export interface BlackMarketOverviewResult {
  items: {
    spec: BlackMarketBuffSpec;
    ownedQty: number;
    activeRemainingMs: number;
  }[];
  currentMoney: bigint;
}

export interface BatchBuffRequest {
  buffId: string;
  quantity: number;
}

export interface BuyBuffResult {
  spec: BlackMarketBuffSpec;
  quantity: number;
  totalCost: bigint;
  ownedAfter: number;
  currentMoney: bigint;
}

export interface BuyBuffBatchResult {
  items: {
    spec: BlackMarketBuffSpec;
    quantity: number;
    subtotalCost: bigint;
    ownedAfter: number;
  }[];
  totalCost: bigint;
  currentMoney: bigint;
}

export interface UseBuffResult {
  spec: BlackMarketBuffSpec;
  remainingOwned: number;
  activeRemainingMs: number;
}

export interface UseBuffBatchResult {
  activated: {
    spec: BlackMarketBuffSpec;
    usedCount: number;
    remainingOwned: number;
    activeRemainingMs: number;
    reachedCap: boolean;
  }[];
  skippedMaxed: BlackMarketBuffSpec[];
}

export interface BountyEntry {
  groupJid: string;
  targetJid: string;
  amount: bigint;
  postersCount: number;
  lastPosterJid: string;
  contributors?: Record<string, string>;
  createdAt: number;
  expiresAt: number;
}

export interface PostBountyResult {
  targetJid: string;
  addedAmount: bigint;
  totalBounty: bigint;
  posterMoney: bigint;
  expiresAt: number;
}

export interface HuntBountyResult {
  won: boolean;
  hunterJid: string;
  targetJid: string;
  hunterPower: number;
  targetPower: number;
  grossBounty: bigint;
  netReward: bigint;
  taxPaid: bigint;
  xpGained: number;
  targetSentToUgd: boolean;
  targetProtectedByBpjs: boolean;
  hunterHpAfter: number;
  failPenaltyPaid: bigint;
  hunterMoneyAfter: bigint;
}
