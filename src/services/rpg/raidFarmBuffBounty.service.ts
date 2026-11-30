import {
  MemberTransactionAsset,
  MemberTransactionType,
  type GroupMemberProfile,
  type Prisma,
  type TenantGroup,
} from "@prisma/client";

import { AppUserError } from "../../errors/appUserError";
import {
  readGroupEventSection,
  writeGroupEventSection,
} from "../group/groupEventState.store";
import { applyGroupXpEvent } from "../group/groupXpEvent.cache";
import { isFlashWeatherActive } from "../group/groupFlashEvent.cache";
import { GroupMemberProfileRepository } from "../../repositories/groupMemberProfile.repository";
import { GroupMemberTransactionRepository } from "../../repositories/groupMemberTransaction.repository";
import { prisma } from "../../repositories/prismaClient";
import {
  clampMoneyCredit,
  formatRemainingDuration,
  formatRupiah,
  MAX_SAFE_MONEY_BIGINT,
  maxBigInt,
  minBigInt,
  percentOfBigInt,
} from "../../utils/currency";
import { normalizeUserJid } from "../../utils/jid";
import { generateCorrelationId } from "../member/memberEconomy.service";
import { defaultRandom, type RandomProvider } from "../member/randomProvider";
import { applyPrestigeMoneyBoost, applyPrestigeXpBoost } from "./careerPrestigeCatalog";
import { creditTreasuryInTx } from "./autoWealthTax";
import {
  COMMODITY_MARKET_TAX_BPS,
  computeMarketFee,
  getDynamicMarketSnapshot,
  type DynamicMarketConfig,
} from "./dynamicMarket.engine";
import { DEFAULT_GROUP_TREASURY } from "./rpgEconomy.service";
import {
  BOUNTY_HUNT_COOLDOWN_MS,
  WORLD_BOSS_ATTACK_COOLDOWN_MS,
  WORLD_BOSS_RESPAWN_COOLDOWN_MS,
} from "./cooldownCatalog";
import {
  applyPhonixActiveXpBonus,
  computeGearDurabilityWear,
  ENCHANT_BOSS_SLAYER_PCT,
  ENCHANT_BOSS_SLAYER_WB_CAP_PCT,
  ENCHANT_EXECUTIONER_CRIT,
  ENCHANT_EXECUTIONER_MONEY_PCT,
  ENCHANT_THORNS_BOSS_DMG_PCT,
  ENCHANT_VAMPIRIC_HEAL,
  PET_CENTAUR_WB_FLAT_DMG,
  PET_KYUBI_ACTIVE_MONEY_PCT,
  resolveFatalHpSurvival,
} from "./rpgCatalog";
import { calculatePlayerCombatPower } from "./rpgInfinite.service";

export { BOUNTY_HUNT_COOLDOWN_MS, WORLD_BOSS_ATTACK_COOLDOWN_MS, WORLD_BOSS_RESPAWN_COOLDOWN_MS };
import {
  BUFF_KEYS,
  computeBossHpDamage,
  getArmorFortressPvpMult,
  getFeaturedPet,
  getRemainingCooldownMs,
  getRemainingJailMs,
  getRemainingUgdMs,
  getSpentSkillPoints,
  getTotalSkillPointsForLevel,
  isBuffActive,
  isInsuranceActive,
  MAX_FARM_PLOTS,
  MAX_PLAYER_HP,
  MAX_SKILL_STAT,
  parseRpgState,
  resolveSetResonance,
  serializeRpgState,
  SKILL_KEYS,
  withBossRaidStatsDelta,
  withBuffUntil,
  withCrateDelta,
  withFarm,
  withHp,
  withItemDelta,
  withItemsDelta,
  withSkills,
  withToolsDurabilityDelta,
  withUgdUntil,
  withUpdatedCooldown,
  type BuffKey,
  type CrateType,
  type FarmPlotState,
  type SkillKey,
} from "./rpgState";

const MAX_ACTIVE_GROUPS = 100;
const MAX_BOUNTIES_PER_GROUP = 20;

export const WORLD_BOSS_TTL_MS = 12 * 60 * 60 * 1000;
export const WORLD_BOSS_MIN_HP = 25;
export const WORLD_BOSS_MIN_DAMAGE_PER_HIT = 250;
export const WORLD_BOSS_MAX_DAMAGE_PER_HIT = 2_800;
export const WORLD_BOSS_MAX_CRIT_DAMAGE_PER_HIT = 3_400;
export const WORLD_BOSS_HISTORY_LIMIT = 5;

export const SKILL_RESET_COST = 5_000_000n;

export const FARM_WATER_SPEEDUP_PERCENT = 35;
export const COMMODITY_MIN_REFRESH_MS = 12 * 60 * 1000;
export const COMMODITY_MAX_REFRESH_MS = 20 * 60 * 1000;
/** Konstanta kompatibilitas interval rata-rata pasar komoditas (15 menit). */
export const COMMODITY_EPOCH_MS = 15 * 60 * 1000;

export const BUFF_DURATION_MS = 60 * 60 * 1000;
export const BUFF_MAX_STACK_MS = 6 * 60 * 60 * 1000;

export const BOUNTY_MIN_AMOUNT = 1_000_000n;
export const BOUNTY_MAX_AMOUNT = 100_000_000n;
export const BOUNTY_TTL_MS = 24 * 60 * 60 * 1000;
export const BOUNTY_FAIL_PENALTY = 500_000n;
export const BOUNTY_FAIL_MAX_PENALTY = 5_000_000n;
export const BOUNTY_FAIL_PENALTY_PERCENT = 8;
export const BOUNTY_EXPIRE_REFUND_PERCENT = 85;
export const BOUNTY_UGD_MS = 5 * 60 * 1000;
export const BOUNTY_TAX_PERCENT = 5;

export interface WorldBossSpec {
  id: string;
  name: string;
  title: string;
  maxHp: number;
  rewardPool: bigint;
  baseXp: number;
  crateDrop: CrateType;
}

export const WORLD_BOSS_CATALOG: readonly WorldBossSpec[] = [
  {
    id: "naga_obsidian",
    name: "Naga Obsidian Purba",
    title: "Penguasa Kawah Gelap",
    maxHp: 75_000,
    rewardPool: 45_000_000n,
    baseXp: 420,
    crateDrop: "mythic",
  },
  {
    id: "titan_petir",
    name: "Titan Petir Langit",
    title: "Penjaga Badai Abadi",
    maxHp: 100_000,
    rewardPool: 65_000_000n,
    baseXp: 540,
    crateDrop: "mythic",
  },
  {
    id: "leviathan_palung",
    name: "Leviathan Palung Gelap",
    title: "Monster Samudra Dalam",
    maxHp: 130_000,
    rewardPool: 90_000_000n,
    baseXp: 680,
    crateDrop: "mythic",
  },
  {
    id: "kaisar_iblis",
    name: "Kaisar Iblis Kawah Merah",
    title: "Tiran Neraka Api",
    maxHp: 165_000,
    rewardPool: 115_000_000n,
    baseXp: 850,
    crateDrop: "legendary",
  },
  {
    id: "mecha_kraken",
    name: "Mecha Kraken Cyber",
    title: "Mesin Penghancur Kota",
    maxHp: 205_000,
    rewardPool: 145_000_000n,
    baseXp: 1_050,
    crateDrop: "legendary",
  },
  {
    id: "dewa_phoenix",
    name: "Dewa Phoenix Abadi",
    title: "Burung Api Legendaris",
    maxHp: 250_000,
    rewardPool: 180_000_000n,
    baseXp: 1_300,
    crateDrop: "legendary",
  },
] as const;

export interface SkillSpec {
  key: SkillKey;
  label: string;
  effect: string;
}

export const SKILL_SPECS: Record<SkillKey, SkillSpec> = {
  str: {
    key: "str",
    label: "Strength (STR)",
    effect: "+1,5% Power tempur & +6 damage World Boss per poin",
  },
  agi: {
    key: "agi",
    label: "Agility (AGI)",
    effect: "+1,5% Crit Boss & +10 Power buru Bounty per poin",
  },
  luk: {
    key: "luk",
    label: "Luck (LUK)",
    effect: "+2% bonus panen ladang ekstra & multiplier Crit Boss",
  },
  int: {
    key: "int",
    label: "Intelligence (INT)",
    effect: "+3% bonus XP dari Raid Boss, Ladang & Bounty",
  },
  cha: {
    key: "cha",
    label: "Charisma (CHA)",
    effect: "+1,5% harga jual panen komoditas (.jualsemua, maks +30%)",
  },
};

export interface FarmCropSpec {
  id: string;
  label: string;
  minLevel: number;
  seedPrice: bigint;
  growMinutes: number;
  minYield: number;
  maxYield: number;
  baseMarketPrice: bigint;
  seedOffset: number;
}

export const FARM_CROP_CATALOG: readonly FarmCropSpec[] = [
  {
    id: "padi",
    label: "Padi Organik",
    minLevel: 1,
    seedPrice: 150_000n,
    growMinutes: 45,
    minYield: 3,
    maxYield: 5,
    baseMarketPrice: 80_000n,
    seedOffset: 101,
  },
  {
    id: "jagung",
    label: "Jagung Manis",
    minLevel: 5,
    seedPrice: 300_000n,
    growMinutes: 75,
    minYield: 3,
    maxYield: 5,
    baseMarketPrice: 150_000n,
    seedOffset: 211,
  },
  {
    id: "kopi",
    label: "Biji Kopi Gayo",
    minLevel: 15,
    seedPrice: 700_000n,
    growMinutes: 135,
    minYield: 3,
    maxYield: 6,
    baseMarketPrice: 320_000n,
    seedOffset: 307,
  },
  {
    id: "kakao",
    label: "Kakao Premium",
    minLevel: 35,
    seedPrice: 1_500_000n,
    growMinutes: 180,
    minYield: 3,
    maxYield: 6,
    baseMarketPrice: 650_000n,
    seedOffset: 409,
  },
  {
    id: "sawit",
    label: "Sawit Emas",
    minLevel: 70,
    seedPrice: 3_000_000n,
    growMinutes: 270,
    minYield: 4,
    maxYield: 7,
    baseMarketPrice: 1_100_000n,
    seedOffset: 521,
  },
  {
    id: "truffle",
    label: "Truffle Hitam",
    minLevel: 120,
    seedPrice: 6_000_000n,
    growMinutes: 360,
    minYield: 3,
    maxYield: 6,
    baseMarketPrice: 2_400_000n,
    seedOffset: 631,
  },
] as const;

export const FARM_CROP_MAP = new Map<string, FarmCropSpec>(
  FARM_CROP_CATALOG.map((c) => [c.id, c]),
);

export interface BlackMarketBuffSpec {
  id: BuffKey;
  itemKey: string;
  label: string;
  price: bigint;
  durationMinutes: number;
  effect: string;
}

export const BLACK_MARKET_CATALOG: readonly BlackMarketBuffSpec[] = [
  {
    id: "jamukuat",
    itemKey: "bm_jamukuat",
    label: "Jamu Kuat Sakti",
    price: 4_500_000n,
    durationMinutes: 60,
    effect: "+25% Combat Power & damage World Boss selama 60 menit",
  },
  {
    id: "jimatcuan",
    itemKey: "bm_jimatcuan",
    label: "Jimat Cuan Maut",
    price: 6_000_000n,
    durationMinutes: 60,
    effect: "+25% uang hadiah World Boss & jual panen ladang selama 60 menit",
  },
  {
    id: "ramuanxp",
    itemKey: "bm_ramuanxp",
    label: "Ramuan Fokus XP",
    price: 5_000_000n,
    durationMinutes: 60,
    effect: "+50% bonus XP dari World Boss, Ladang & Bounty selama 60 menit",
  },
  {
    id: "perisaibaja",
    itemKey: "bm_perisaibaja",
    label: "Perisai Baja Hitam",
    price: 5_000_000n,
    durationMinutes: 60,
    effect: "-35% damage HP saat Raid Boss & +25% pertahanan saat diburu Bounty",
  },
] as const;

export const BLACK_MARKET_MAP = new Map<BuffKey, BlackMarketBuffSpec>(
  BLACK_MARKET_CATALOG.map((b) => [b.id, b]),
);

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

interface RaidProfileStore {
  findOrCreate(groupJid: string, userJid: string, tx?: unknown): Promise<GroupMemberProfile>;
  findByGroupAndUser(
    groupJid: string,
    userJid: string,
    tx?: unknown,
  ): Promise<GroupMemberProfile | null>;
  listTopByBossDamage?(
    groupJid: string,
    limit?: number,
  ): Promise<
    {
      profile: GroupMemberProfile;
      totalDamage: number;
      bossKills: number;
      bossMvpCount: number;
    }[]
  >;
}

interface RaidTxStore {
  create(
    data: {
      profileId: string;
      groupJid: string;
      userJid: string;
      actorJid?: string;
      targetUserJid?: string;
      asset: MemberTransactionAsset;
      type: MemberTransactionType;
      amount: number | bigint;
      balanceBefore?: number | bigint;
      balanceAfter?: number | bigint;
      correlationId?: string;
      note?: string;
    },
    tx?: unknown,
  ): Promise<unknown>;
}

interface RaidTx {
  groupMemberProfile: {
    updateMany(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }): Promise<{ count: number }>;
    findUniqueOrThrow(args: { where: Record<string, unknown> }): Promise<GroupMemberProfile>;
    update(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }): Promise<GroupMemberProfile>;
  };
  tenantGroup?: {
    findUnique(args: { where: { groupJid: string } }): Promise<TenantGroup | null>;
    update(args: {
      where: { groupJid: string };
      data: Record<string, unknown>;
    }): Promise<TenantGroup>;
  };
}

interface RaidDb {
  $transaction<T>(fn: (tx: RaidTx) => Promise<T>): Promise<T>;
  tenantGroup?: {
    findUnique(args: { where: { groupJid: string } }): Promise<TenantGroup | null>;
    update(args: {
      where: { groupJid: string };
      data: Record<string, unknown>;
    }): Promise<TenantGroup>;
  };
}

const COMMODITY_MARKET_CONFIG: DynamicMarketConfig = {
  marketId: "commodity",
  minRefreshMs: COMMODITY_MIN_REFRESH_MS,
  maxRefreshMs: COMMODITY_MAX_REFRESH_MS,
  shockChance: 0.12,
  assets: FARM_CROP_CATALOG.map((crop) => ({
    id: crop.id,
    volatility: 0.24,
    minMultiplier: 0.75,
    maxMultiplier: 1.55,
    targetMeanMultiplier: 1.08,
  })),
};

export function getCommodityMarketQuotesAt(nowMs: number = Date.now()): {
  quotes: CommodityQuote[];
  nextRefreshMs: number;
} {
  const snapshot = getDynamicMarketSnapshot(COMMODITY_MARKET_CONFIG, nowMs);

  const quotes: CommodityQuote[] = FARM_CROP_CATALOG.map((crop) => {
    const asset = snapshot.assets[crop.id];
    const curFactor = asset?.multiplier ?? 1;
    const prevFactor = asset?.previousMultiplier ?? 1;
    const price = (crop.baseMarketPrice * BigInt(Math.round(curFactor * 100))) / 100n;
    const changePercent =
      prevFactor > 0 ? Math.round(((curFactor - prevFactor) / prevFactor) * 100) : 0;
    const trend: CommodityQuote["trend"] =
      changePercent > 2 ? "NAIK" : changePercent < -2 ? "TURUN" : "STABIL";
    return { crop, price, changePercent, trend };
  });

  return { quotes, nextRefreshMs: snapshot.nextRefreshMs };
}

function evictOldestIfNeeded<K, V>(map: Map<K, V>, maxEntries: number): void {
  while (map.size > maxEntries) {
    const firstKey = map.keys().next().value;
    if (firstKey === undefined) break;
    map.delete(firstKey);
  }
}

function buildDamageRankings(
  damageByUser: Map<string, number>,
): { userJid: string; damage: number; sharePercent: number }[] {
  let total = 0;
  for (const dmg of damageByUser.values()) {
    total += dmg;
  }
  const entries = Array.from(damageByUser.entries())
    .filter(([, dmg]) => dmg > 0)
    .sort((a, b) => b[1] - a[1]);

  return entries.map(([userJid, damage]) => ({
    userJid,
    damage,
    sharePercent: total > 0 ? Math.round((damage / total) * 1000) / 10 : 0,
  }));
}

function applyXpMultipliers(
  baseXp: number,
  intStat: number,
  hasXpBuff: boolean,
  groupJid?: string,
  nowMs: number = Date.now(),
): number {
  const intMult = 1 + intStat * 0.03;
  const buffMult = hasXpBuff ? 1.5 : 1;
  const computed = Math.max(1, Math.round(baseXp * intMult * buffMult));
  return groupJid ? applyGroupXpEvent(groupJid, computed, nowMs) : computed;
}

const WORLD_BOSS_SPEC_MAP = new Map<string, WorldBossSpec>(
  WORLD_BOSS_CATALOG.map((spec) => [spec.id, spec]),
);

function parsePersistedWorldBossState(
  groupJid: string,
  raw: unknown,
): {
  active: ActiveWorldBoss | null;
  respawnAt: number;
  history: DefeatedBossRecord[];
} {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { active: null, respawnAt: 0, history: [] };
  }
  const obj = raw as Record<string, unknown>;

  let active: ActiveWorldBoss | null = null;
  if (obj.active && typeof obj.active === "object" && !Array.isArray(obj.active)) {
    const a = obj.active as Record<string, unknown>;
    const specId = typeof a.specId === "string" ? a.specId : "";
    const spec = WORLD_BOSS_SPEC_MAP.get(specId);
    if (
      spec &&
      typeof a.currentHp === "number" &&
      Number.isFinite(a.currentHp) &&
      typeof a.spawnedAt === "number" &&
      typeof a.expiresAt === "number"
    ) {
      const damageByUser = new Map<string, number>();
      if (a.damageByUser && typeof a.damageByUser === "object" && !Array.isArray(a.damageByUser)) {
        for (const [jid, dmg] of Object.entries(a.damageByUser as Record<string, unknown>)) {
          if (typeof dmg === "number" && Number.isFinite(dmg) && dmg > 0) {
            damageByUser.set(jid, Math.floor(dmg));
          }
        }
      }
      active = {
        groupJid,
        spec,
        currentHp: Math.max(0, Math.min(spec.maxHp, Math.floor(a.currentHp))),
        spawnedAt: Math.floor(a.spawnedAt),
        expiresAt: Math.floor(a.expiresAt),
        damageByUser,
        hitsCount:
          typeof a.hitsCount === "number" && Number.isFinite(a.hitsCount) && a.hitsCount >= 0
            ? Math.floor(a.hitsCount)
            : 0,
      };
    }
  }

  const respawnAt =
    typeof obj.respawnAt === "number" && Number.isFinite(obj.respawnAt) && obj.respawnAt > 0
      ? Math.floor(obj.respawnAt)
      : 0;

  const history: DefeatedBossRecord[] = [];
  if (Array.isArray(obj.history)) {
    for (const item of obj.history) {
      if (history.length >= WORLD_BOSS_HISTORY_LIMIT) break;
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const rec = item as Record<string, unknown>;
      if (typeof rec.bossName !== "string" || typeof rec.maxHp !== "number") continue;
      const rankings: { userJid: string; damage: number; sharePercent: number }[] = [];
      if (Array.isArray(rec.rankings)) {
        for (const r of rec.rankings) {
          if (!r || typeof r !== "object" || Array.isArray(r)) continue;
          const rr = r as Record<string, unknown>;
          if (typeof rr.userJid === "string" && typeof rr.damage === "number") {
            rankings.push({
              userJid: rr.userJid,
              damage: Math.floor(rr.damage),
              sharePercent: typeof rr.sharePercent === "number" ? rr.sharePercent : 0,
            });
          }
        }
      }
      history.push({
        bossId: typeof rec.bossId === "string" ? rec.bossId : undefined,
        bossName: rec.bossName,
        maxHp: Math.floor(rec.maxHp),
        remainingHp: typeof rec.remainingHp === "number" ? Math.floor(rec.remainingHp) : 0,
        outcome: rec.outcome === "escaped" ? "escaped" : "defeated",
        defeatedAt:
          typeof rec.defeatedAt === "number" && Number.isFinite(rec.defeatedAt)
            ? Math.floor(rec.defeatedAt)
            : 0,
        finisherJid: typeof rec.finisherJid === "string" ? rec.finisherJid : null,
        rankings,
      });
    }
  }

  return { active, respawnAt, history };
}

function serializePersistedWorldBossState(
  active: ActiveWorldBoss | null,
  respawnAt: number,
  history: DefeatedBossRecord[],
): Prisma.InputJsonValue {
  const damageObj: Record<string, number> = {};
  if (active) {
    for (const [jid, dmg] of active.damageByUser.entries()) {
      if (dmg > 0) damageObj[jid] = dmg;
    }
  }

  return {
    active: active
      ? {
          specId: active.spec.id,
          currentHp: active.currentHp,
          spawnedAt: active.spawnedAt,
          expiresAt: active.expiresAt,
          hitsCount: active.hitsCount,
          damageByUser: damageObj,
        }
      : null,
    respawnAt: Math.max(0, Math.floor(respawnAt)),
    history: history.slice(0, WORLD_BOSS_HISTORY_LIMIT).map((h) => ({
      bossId: h.bossId ?? null,
      bossName: h.bossName,
      maxHp: h.maxHp,
      remainingHp: h.remainingHp ?? 0,
      outcome: h.outcome,
      defeatedAt: h.defeatedAt,
      finisherJid: h.finisherJid,
      rankings: h.rankings.slice(0, 15).map((r) => ({
        userJid: r.userJid,
        damage: r.damage,
        sharePercent: r.sharePercent,
      })),
    })),
  };
}

function parsePersistedBountiesSection(
  groupJid: string,
  raw: unknown,
): Map<string, BountyEntry> {
  const board = new Map<string, BountyEntry>();
  if (!Array.isArray(raw)) return board;
  for (const item of raw) {
    if (board.size >= MAX_BOUNTIES_PER_GROUP) break;
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const b = item as Record<string, unknown>;
    if (
      typeof b.targetJid === "string" &&
      b.targetJid.length > 0 &&
      typeof b.amount === "string" &&
      /^\d+$/.test(b.amount) &&
      typeof b.expiresAt === "number" &&
      Number.isFinite(b.expiresAt)
    ) {
      const amount = BigInt(b.amount);
      if (amount <= 0n) continue;
      const lastPosterJid = typeof b.lastPosterJid === "string" ? b.lastPosterJid : "";
      const parsedContributors: Record<string, string> = {};
      if (b.contributors && typeof b.contributors === "object" && !Array.isArray(b.contributors)) {
        for (const [k, v] of Object.entries(b.contributors as Record<string, unknown>)) {
          if (k.length > 0 && typeof v === "string" && /^\d+$/.test(v) && BigInt(v) > 0n) {
            parsedContributors[k] = v;
          }
        }
      }
      if (Object.keys(parsedContributors).length === 0 && lastPosterJid.length > 0) {
        parsedContributors[lastPosterJid] = amount.toString();
      }
      board.set(b.targetJid, {
        groupJid,
        targetJid: b.targetJid,
        amount,
        postersCount:
          typeof b.postersCount === "number" && Number.isInteger(b.postersCount) && b.postersCount > 0
            ? b.postersCount
            : 1,
        lastPosterJid,
        ...(Object.keys(parsedContributors).length > 0 ? { contributors: parsedContributors } : {}),
        createdAt:
          typeof b.createdAt === "number" && Number.isFinite(b.createdAt)
            ? Math.floor(b.createdAt)
            : 0,
        expiresAt: Math.floor(b.expiresAt),
      });
    }
  }
  return board;
}

function serializePersistedBountiesSection(
  board: Map<string, BountyEntry> | undefined,
): Prisma.InputJsonValue {
  if (!board || board.size === 0) return [];
  return Array.from(board.values())
    .slice(0, MAX_BOUNTIES_PER_GROUP)
    .map((entry) => ({
      targetJid: entry.targetJid,
      amount: entry.amount.toString(),
      postersCount: entry.postersCount,
      lastPosterJid: entry.lastPosterJid,
      ...(entry.contributors ? { contributors: entry.contributors } : {}),
      createdAt: entry.createdAt,
      expiresAt: entry.expiresAt,
    }));
}

export class RaidFarmBuffBountyService {
  private readonly activeBossByGroup = new Map<string, ActiveWorldBoss>();
  private readonly bossHistoryByGroup = new Map<string, DefeatedBossRecord[]>();
  private readonly bossRespawnAtByGroup = new Map<string, number>();
  private readonly hydratedBossGroups = new Set<string>();
  private readonly bountiesByGroup = new Map<string, Map<string, BountyEntry>>();
  private readonly hydratedBountyGroups = new Set<string>();

  constructor(
    private readonly profileRepo: RaidProfileStore = new GroupMemberProfileRepository(),
    private readonly txRepo: RaidTxStore = new GroupMemberTransactionRepository(),
    private readonly random: RandomProvider = defaultRandom,
    private readonly db: RaidDb = prisma,
  ) {}

  private async hydrateGroupBountyState(groupJid: string): Promise<void> {
    if (this.hydratedBountyGroups.has(groupJid)) return;
    this.hydratedBountyGroups.add(groupJid);

    const raw = await readGroupEventSection(this.db.tenantGroup, groupJid, "bounties");
    if (!raw) return;
    const board = parsePersistedBountiesSection(groupJid, raw);
    if (board.size > 0) {
      this.bountiesByGroup.set(groupJid, board);
      evictOldestIfNeeded(this.bountiesByGroup, MAX_ACTIVE_GROUPS);
    }
  }

  private async persistGroupBountyState(groupJid: string): Promise<void> {
    await writeGroupEventSection(
      this.db.tenantGroup,
      groupJid,
      "bounties",
      serializePersistedBountiesSection(this.bountiesByGroup.get(groupJid)),
    );
  }

  private async hydrateGroupBossState(groupJid: string): Promise<void> {
    if (this.hydratedBossGroups.has(groupJid)) return;
    this.hydratedBossGroups.add(groupJid);

    if (!this.db.tenantGroup) return;
    try {
      const tenant = await this.db.tenantGroup.findUnique({ where: { groupJid } });
      if (!tenant?.worldBossState) return;
      const parsed = parsePersistedWorldBossState(groupJid, tenant.worldBossState);
      if (parsed.active) {
        this.activeBossByGroup.set(groupJid, parsed.active);
        evictOldestIfNeeded(this.activeBossByGroup, MAX_ACTIVE_GROUPS);
      }
      if (parsed.respawnAt > 0) {
        this.bossRespawnAtByGroup.set(groupJid, parsed.respawnAt);
        evictOldestIfNeeded(this.bossRespawnAtByGroup, MAX_ACTIVE_GROUPS);
      }
      if (parsed.history.length > 0) {
        this.bossHistoryByGroup.set(groupJid, parsed.history);
        evictOldestIfNeeded(this.bossHistoryByGroup, MAX_ACTIVE_GROUPS);
      }
    } catch {
      // Abaikan jika gagal membaca state boss dari DB; fallback aman ke state in-memory
    }
  }

  private async persistGroupBossState(groupJid: string, tx?: RaidTx): Promise<void> {
    const tenantClient = tx?.tenantGroup ?? this.db.tenantGroup;
    if (!tenantClient) return;
    const payload = serializePersistedWorldBossState(
      this.activeBossByGroup.get(groupJid) ?? null,
      this.bossRespawnAtByGroup.get(groupJid) ?? 0,
      this.bossHistoryByGroup.get(groupJid) ?? [],
    );
    try {
      await tenantClient.update({
        where: { groupJid },
        data: { worldBossState: payload },
      });
    } catch {
      // Abaikan jika tenant mock belum dibuat di unit test
    }
  }

  private pushBossHistory(groupJid: string, record: DefeatedBossRecord): void {
    const prev = this.bossHistoryByGroup.get(groupJid) ?? [];
    const next = [record, ...prev].slice(0, WORLD_BOSS_HISTORY_LIMIT);
    this.bossHistoryByGroup.set(groupJid, next);
    evictOldestIfNeeded(this.bossHistoryByGroup, MAX_ACTIVE_GROUPS);
  }

  private createFreshWorldBoss(groupJid: string, nowMs: number): ActiveWorldBoss {
    const idx = this.random.intBetween(0, WORLD_BOSS_CATALOG.length - 1);
    const spec = WORLD_BOSS_CATALOG[idx] ?? WORLD_BOSS_CATALOG[0];
    if (!spec) {
      throw new AppUserError("Katalog World Boss tidak tersedia.");
    }

    const boss: ActiveWorldBoss = {
      groupJid,
      spec,
      currentHp: spec.maxHp,
      spawnedAt: nowMs,
      expiresAt: nowMs + WORLD_BOSS_TTL_MS,
      damageByUser: new Map<string, number>(),
      hitsCount: 0,
    };
    this.activeBossByGroup.set(groupJid, boss);
    evictOldestIfNeeded(this.activeBossByGroup, MAX_ACTIVE_GROUPS);
    return boss;
  }

  // ======================== 1. WORLD BOSS RAID ========================

  async inspectOrSpawnWorldBoss(
    groupJid: string,
    nowMs: number = Date.now(),
  ): Promise<WorldBossInspectResult> {
    await this.hydrateGroupBossState(groupJid);
    const expiredChanged = this.sweepBosses(nowMs);
    if (expiredChanged) {
      await this.persistGroupBossState(groupJid);
    }

    const existing = this.activeBossByGroup.get(groupJid);
    if (existing && existing.currentHp > 0 && existing.expiresAt > nowMs) {
      return {
        spawned: false,
        boss: existing,
        topDamagers: buildDamageRankings(existing.damageByUser),
        remainingMs: existing.expiresAt - nowMs,
      };
    }

    const respawnAt = this.bossRespawnAtByGroup.get(groupJid) ?? 0;
    if (respawnAt > nowMs) {
      throw new AppUserError(
        `World Boss baru saja dikalahkan! Boss berikutnya muncul dalam *${formatRemainingDuration(respawnAt - nowMs)}*.`,
      );
    }

    const boss = this.createFreshWorldBoss(groupJid, nowMs);
    await this.persistGroupBossState(groupJid);

    return {
      spawned: true,
      boss,
      topDamagers: [],
      remainingMs: WORLD_BOSS_TTL_MS,
    };
  }

  async getWorldBossStatus(
    groupJid: string,
    nowMs: number = Date.now(),
  ): Promise<{
    active: ActiveWorldBoss | null;
    topDamagers: { userJid: string; damage: number; sharePercent: number }[];
    remainingMs: number;
    respawnRemainingMs: number;
    lastDefeated: DefeatedBossRecord | null;
    history: DefeatedBossRecord[];
  }> {
    await this.hydrateGroupBossState(groupJid);
    const expiredChanged = this.sweepBosses(nowMs);
    if (expiredChanged) {
      await this.persistGroupBossState(groupJid);
    }

    const active = this.activeBossByGroup.get(groupJid) ?? null;
    const respawnAt = this.bossRespawnAtByGroup.get(groupJid) ?? 0;
    const history = this.bossHistoryByGroup.get(groupJid) ?? [];
    return {
      active,
      topDamagers: active ? buildDamageRankings(active.damageByUser) : [],
      remainingMs: active ? Math.max(0, active.expiresAt - nowMs) : 0,
      respawnRemainingMs: Math.max(0, respawnAt - nowMs),
      lastDefeated: history[0] ?? null,
      history,
    };
  }

  async getAllTimeTopBossDamage(
    groupJid: string,
    limit = 10,
  ): Promise<AllTimeBossDamageEntry[]> {
    if (!this.profileRepo.listTopByBossDamage) {
      return [];
    }
    const rows = await this.profileRepo.listTopByBossDamage(groupJid, limit);
    return rows.map((row) => ({
      userJid: row.profile.userJid,
      totalDamage: row.totalDamage,
      bossKills: row.bossKills,
      bossMvpCount: row.bossMvpCount,
    }));
  }

  async getWorldBossHistory(
    groupJid: string,
    nowMs: number = Date.now(),
  ): Promise<DefeatedBossRecord[]> {
    await this.hydrateGroupBossState(groupJid);
    const expiredChanged = this.sweepBosses(nowMs);
    if (expiredChanged) {
      await this.persistGroupBossState(groupJid);
    }
    return this.bossHistoryByGroup.get(groupJid) ?? [];
  }

  async getTopBossDamage(
    groupJid: string,
    nowMs: number = Date.now(),
  ): Promise<TopBossDamageResult | null> {
    await this.hydrateGroupBossState(groupJid);
    const expiredChanged = this.sweepBosses(nowMs);
    if (expiredChanged) {
      await this.persistGroupBossState(groupJid);
    }

    const active = this.activeBossByGroup.get(groupJid);
    const history = this.bossHistoryByGroup.get(groupJid) ?? [];
    const allTimeTop = await this.getAllTimeTopBossDamage(groupJid, 5);

    if (active && active.damageByUser.size > 0) {
      return {
        source: "active",
        isActive: true,
        bossName: active.spec.name,
        currentHp: active.currentHp,
        maxHp: active.spec.maxHp,
        activeBossPendingName: null,
        rankings: buildDamageRankings(active.damageByUser),
        allTimeTop,
      };
    }

    const last = history[0];
    if (last && last.rankings.length > 0) {
      return {
        source: "last",
        isActive: false,
        bossName: last.bossName,
        outcome: last.outcome,
        currentHp: last.remainingHp ?? 0,
        maxHp: last.maxHp,
        activeBossPendingName: active ? active.spec.name : null,
        rankings: last.rankings,
        allTimeTop,
      };
    }

    if (allTimeTop.length > 0) {
      return {
        source: "alltime",
        isActive: Boolean(active),
        bossName: active ? active.spec.name : "All-Time Raid",
        currentHp: active ? active.currentHp : 0,
        maxHp: active ? active.spec.maxHp : 0,
        activeBossPendingName: active ? active.spec.name : null,
        rankings: [],
        allTimeTop,
      };
    }

    return null;
  }

  async attackWorldBoss(
    groupJid: string,
    userJid: string,
    nowMs: number = Date.now(),
  ): Promise<WorldBossAttackResult> {
    await this.hydrateGroupBossState(groupJid);
    const expiredChanged = this.sweepBosses(nowMs);
    if (expiredChanged) {
      await this.persistGroupBossState(groupJid);
    }

    const normUser = normalizeUserJid(userJid);
    if (!normUser) {
      throw new AppUserError("Identitas pengguna tidak valid.");
    }

    let boss = this.activeBossByGroup.get(groupJid);
    let autoSpawned = false;
    if (!boss || boss.currentHp <= 0 || boss.expiresAt <= nowMs) {
      const respawnAt = this.bossRespawnAtByGroup.get(groupJid) ?? 0;
      if (respawnAt > nowMs) {
        throw new AppUserError(
          `World Boss sedang istirahat! Boss baru muncul dalam *${formatRemainingDuration(respawnAt - nowMs)}*.`,
        );
      }
      boss = this.createFreshWorldBoss(groupJid, nowMs);
      autoSpawned = true;
    }

    const activeBoss = boss;
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, normUser, tx);
      const state = parseRpgState(profile.rpgState);

      const jailRem = getRemainingJailMs(state, nowMs);
      if (jailRem > 0) {
        throw new AppUserError(
          `Kamu sedang di penjara (*${formatRemainingDuration(jailRem)}*)! Tidak bisa ikut raid.`,
        );
      }
      const ugdRem = getRemainingUgdMs(state, nowMs);
      if (ugdRem > 0) {
        throw new AppUserError(
          `Kamu sedang dirawat di UGD (*${formatRemainingDuration(ugdRem)}*)! Pulihkan diri dulu.`,
        );
      }
      if (state.hp < WORLD_BOSS_MIN_HP) {
        throw new AppUserError(
          `HP terlalu rendah (${String(state.hp)}/${String(MAX_PLAYER_HP)})! Gunakan *.heal* sebelum menyerang World Boss.`,
        );
      }

      const cdRem = getRemainingCooldownMs(state, "worldboss_hit", WORLD_BOSS_ATTACK_COOLDOWN_MS, nowMs);
      if (cdRem > 0) {
        throw new AppUserError(
          `Tenagamu masih pulih! Serang World Boss lagi dalam *${formatRemainingDuration(cdRem)}*.`,
        );
      }

      const power = calculatePlayerCombatPower(profile.level, state, undefined, nowMs);
      const featured = getFeaturedPet(state);
      const swordActive = state.tools.sword.level > 0 && state.tools.sword.durability > 0;
      const armorActive = state.tools.armor.level > 0 && state.tools.armor.durability > 0;
      const swordEnchant = swordActive ? state.tools.sword.enchant : null;
      const armorEnchant = armorActive ? state.tools.armor.enchant : null;
      const bossSlayerPct =
        swordEnchant?.id === "boss_slayer" ? ENCHANT_BOSS_SLAYER_PCT[swordEnchant.tier] : 0;
      const bossSlayerWbCapPct =
        swordEnchant?.id === "boss_slayer" ? ENCHANT_BOSS_SLAYER_WB_CAP_PCT[swordEnchant.tier] : 0;
      const thornsBossPct =
        armorEnchant?.id === "thorns" ? ENCHANT_THORNS_BOSS_DMG_PCT[armorEnchant.tier] : 0;
      const executionerCritBonus =
        swordEnchant?.id === "executioner" ? ENCHANT_EXECUTIONER_CRIT[swordEnchant.tier] : 0;
      const variancePct = this.random.intBetween(150, 210);
      const critChance = Math.min(0.6, 0.1 + state.skills.agi * 0.015 + executionerCritBonus);
      const isCrit = this.random.chance(critChance);
      const critMult = isCrit ? 1.45 + state.skills.luk * 0.008 : 1;

      const bossSlayerFactor = 1 + bossSlayerPct / 100;
      const thornsCounterFactor = 1 + thornsBossPct / 100;
      const centaurFlatDmg =
        featured?.id === "centaur" && featured.stage > 0
          ? PET_CENTAUR_WB_FLAT_DMG[featured.stage]
          : 0;
      const bossFrenzyActive = isFlashWeatherActive(groupJid, "boss_frenzy", nowMs);
      const frenzyDmgMult = bossFrenzyActive ? 1.3 : 1;
      const rawUncapped = Math.round(
        (((power * variancePct) / 100 + state.skills.str * 6 + centaurFlatDmg) *
          critMult *
          bossSlayerFactor *
          thornsCounterFactor *
          frenzyDmgMult),
      );
      const resonance = resolveSetResonance(state);
      const highGearBonusCapPct =
        state.tools.sword.level >= 20 && swordActive
          ? Math.min(20, (state.tools.sword.level - 15) * 2) + resonance.worldBossCapBonusPct
          : 0;
      const basePerHitCap = isCrit ? WORLD_BOSS_MAX_CRIT_DAMAGE_PER_HIT : WORLD_BOSS_MAX_DAMAGE_PER_HIT;
      const effectivePerHitCap = Math.round(
        basePerHitCap *
          (1 + bossSlayerWbCapPct / 100) *
          (1 + highGearBonusCapPct / 100) *
          frenzyDmgMult,
      );
      const cappedHit = Math.max(WORLD_BOSS_MIN_DAMAGE_PER_HIT, Math.min(effectivePerHitCap, rawUncapped));
      const damageDealt = Math.min(activeBoss.currentHp, cappedHit);

      const rawCounter =
        this.random.intBetween(24, 40) + (state.tools.sword.level >= 20 ? 6 : 0);
      const shieldFactor = isBuffActive(state, "perisaibaja", nowMs) ? 0.65 : 1;
      const hpLost = computeBossHpDamage(
        rawCounter,
        state,
        isBuffActive(state, "perisaibaja", nowMs) ? 10 : 14,
        shieldFactor,
      );
      const rawHpAfter = Math.max(0, state.hp - hpLost);
      const fatalGuard = resolveFatalHpSurvival(rawHpAfter, true, state, (c) =>
        this.random.chance(c),
      );
      const safeHpBase = Math.max(1, fatalGuard.hpAfter);
      const vampiricHealed =
        swordEnchant?.id === "vampiric" ? ENCHANT_VAMPIRIC_HEAL[swordEnchant.tier] : 0;
      const hpAfter =
        vampiricHealed > 0 ? Math.min(MAX_PLAYER_HP, safeHpBase + vampiricHealed) : safeHpBase;

      const basePartXp = bossFrenzyActive ? Math.round(45 * 1.35) : 45;
      const participationXp = applyPrestigeXpBoost(
        applyPhonixActiveXpBonus(
          applyXpMultipliers(
            basePartXp,
            state.skills.int,
            isBuffActive(state, "ramuanxp", nowMs),
            groupJid,
            nowMs,
          ),
          state,
        ),
        state.prestige,
      );

      // Direct reward per hit agar setiap anggota antusias berkontribusi menyerang World Boss
      const execMoneyBonusPct =
        isCrit && swordEnchant?.id === "executioner" ? ENCHANT_EXECUTIONER_MONEY_PCT : 0;
      const kyubiHitMoneyPct =
        featured?.id === "kyubi" && featured.stage > 0
          ? PET_KYUBI_ACTIVE_MONEY_PCT[featured.stage]
          : 0;
      const rawHitMoney = applyPrestigeMoneyBoost(
        (BigInt(Math.max(150_000, damageDealt * 350)) *
          BigInt(100 + execMoneyBonusPct + kyubiHitMoneyPct)) /
          100n,
        state.prestige,
      );
      const hitMoneyGained = clampMoneyCredit(profile.moneyBalance, rawHitMoney);

      const maxCombatLv = Math.max(
        swordActive ? state.tools.sword.level : 0,
        armorActive ? state.tools.armor.level : 0,
      );
      const wearDelta = computeGearDurabilityWear(
        maxCombatLv,
        5,
        featured,
        this.random.chance(0.35),
      );
      let updatedState = withUpdatedCooldown(withHp(state, hpAfter), "worldboss_hit", nowMs);
      updatedState = withToolsDurabilityDelta(updatedState, { sword: wearDelta, armor: wearDelta });
      updatedState = withBossRaidStatsDelta(updatedState, { damageDelta: damageDealt });

      const updatedAttacker = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          ...(hitMoneyGained > 0n
            ? {
                moneyBalance: { increment: hitMoneyGained },
                totalMoneyEarned: { increment: hitMoneyGained },
              }
            : {}),
          experience: { increment: participationXp },
          rpgState: serializeRpgState(updatedState),
        },
      });

      if (hitMoneyGained > 0n) {
        await this.txRepo.create(
          {
            profileId: profile.id,
            groupJid,
            userJid: normUser,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.RPG_EARN,
            amount: hitMoneyGained,
            balanceBefore: profile.moneyBalance,
            balanceAfter: updatedAttacker.moneyBalance,
            correlationId,
            note: "worldboss_hit",
          },
          tx,
        );
      }

      activeBoss.currentHp = Math.max(0, activeBoss.currentHp - damageDealt);
      activeBoss.hitsCount += 1;
      activeBoss.damageByUser.set(normUser, (activeBoss.damageByUser.get(normUser) ?? 0) + damageDealt);

      if (activeBoss.currentHp > 0) {
        await this.persistGroupBossState(groupJid, tx);
        return {
          autoSpawned,
          bossName: activeBoss.spec.name,
          damageDealt,
          isCrit,
          bossHpAfter: activeBoss.currentHp,
          bossMaxHp: activeBoss.spec.maxHp,
          hpLost,
          hpAfter,
          hitMoneyGained,
          participationXp,
          defeated: false,
          distributions: [],
          totalPoolPaid: 0n,
        };
      }

      // Boss defeated! Distribute pool proportionally with single-attacker anti-monopoly cap
      const rankings = buildDamageRankings(activeBoss.damageByUser);
      const totalDamage = rankings.reduce((acc, r) => acc + r.damage, 0);
      const distributions: WorldBossRewardDistribution[] = [];
      let totalPoolPaid = 0n;
      const maxSharePercent = rankings.length <= 1 ? 55 : 45;
      const maxPoolPerUser = percentOfBigInt(activeBoss.spec.rewardPool, maxSharePercent);
      const isMultiAttacker = rankings.length > 1;

      for (let i = 0; i < rankings.length; i += 1) {
        const entry = rankings[i];
        if (!entry) continue;
        const memberProf = await this.profileRepo.findOrCreate(groupJid, entry.userJid, tx);
        const memberState = parseRpgState(memberProf.rpgState);
        const isMvp = i === 0;
        const isFinisher = entry.userJid === normUser;
        const damageRatio = totalDamage > 0 ? entry.damage / totalDamage : 1;
        const qualifiesForBossCrate = !isMultiAttacker || damageRatio >= 0.05;
        const qualifiesForAnyCrate = !isMultiAttacker || damageRatio >= 0.03;
        const leechXpScale =
          isMultiAttacker && damageRatio < 0.03 ? Math.max(0.15, damageRatio / 0.03) : 1;

        const rawShare =
          totalDamage > 0
            ? (activeBoss.spec.rewardPool * BigInt(entry.damage)) / BigInt(totalDamage)
            : maxPoolPerUser;
        const baseShare = minBigInt(rawShare, maxPoolPerUser);
        const mvpBonus = isMvp ? percentOfBigInt(baseShare, 15) : 0n;
        const lukBonus =
          memberState.skills.luk > 0
            ? percentOfBigInt(baseShare, Math.min(20, memberState.skills.luk))
            : 0n;
        const buffBonus = isBuffActive(memberState, "jimatcuan", nowMs)
          ? percentOfBigInt(baseShare + mvpBonus + lukBonus, 25)
          : 0n;

        const grossMoney = applyPrestigeMoneyBoost(
          baseShare + mvpBonus + lukBonus + buffBonus,
          memberState.prestige,
        );
        const moneyGained = clampMoneyCredit(memberProf.moneyBalance, grossMoney);

        const baseKillXp = activeBoss.spec.baseXp + (isMvp ? 120 : 0) + (isFinisher ? 150 : 0);
        const rawXp = Math.max(10, Math.round(baseKillXp * leechXpScale));
        const xpGained = applyPrestigeXpBoost(
          applyXpMultipliers(
            rawXp,
            memberState.skills.int,
            isBuffActive(memberState, "ramuanxp", nowMs),
            groupJid,
            nowMs,
          ),
          memberState.prestige,
        );

        const crateGained: CrateType | null = !qualifiesForAnyCrate
          ? null
          : i < 2 && qualifiesForBossCrate
            ? activeBoss.spec.crateDrop
            : "common";
        let nextMemberState = crateGained
          ? withCrateDelta(memberState, crateGained, 1)
          : memberState;
        nextMemberState = withBossRaidStatsDelta(nextMemberState, {
          killsDelta: 1,
          mvpDelta: isMvp ? 1 : 0,
        });

        const updatedMember = await tx.groupMemberProfile.update({
          where: { id: memberProf.id },
          data: {
            moneyBalance: { increment: moneyGained },
            totalMoneyEarned: { increment: moneyGained },
            experience: { increment: xpGained },
            rpgState: serializeRpgState(nextMemberState),
          },
        });

        if (moneyGained > 0n) {
          await this.txRepo.create(
            {
              profileId: memberProf.id,
              groupJid,
              userJid: entry.userJid,
              asset: MemberTransactionAsset.MONEY,
              type: MemberTransactionType.RPG_EARN,
              amount: moneyGained,
              balanceBefore: memberProf.moneyBalance,
              balanceAfter: updatedMember.moneyBalance,
              correlationId,
              note: `worldboss_${activeBoss.spec.id}`,
            },
            tx,
          );
        }

        totalPoolPaid += moneyGained;
        distributions.push({
          userJid: entry.userJid,
          damage: entry.damage,
          sharePercent: entry.sharePercent,
          moneyGained,
          xpGained,
          crateGained,
          isMvp,
          isFinisher,
        });
      }

      this.activeBossByGroup.delete(groupJid);
      this.bossRespawnAtByGroup.set(groupJid, nowMs + WORLD_BOSS_RESPAWN_COOLDOWN_MS);
      this.pushBossHistory(groupJid, {
        bossId: activeBoss.spec.id,
        bossName: activeBoss.spec.name,
        maxHp: activeBoss.spec.maxHp,
        remainingHp: 0,
        outcome: "defeated",
        defeatedAt: nowMs,
        finisherJid: normUser,
        rankings,
      });
      evictOldestIfNeeded(this.bossRespawnAtByGroup, MAX_ACTIVE_GROUPS);
      await this.persistGroupBossState(groupJid, tx);

      return {
        autoSpawned,
        bossName: activeBoss.spec.name,
        damageDealt,
        isCrit,
        bossHpAfter: 0,
        bossMaxHp: activeBoss.spec.maxHp,
        hpLost,
        hpAfter,
        hitMoneyGained,
        participationXp,
        defeated: true,
        distributions,
        totalPoolPaid,
      };
    });
  }

  // ======================== 2. SKILL TREE ========================

  async getSkillOverview(
    groupJid: string,
    userJid: string,
    nowMs: number = Date.now(),
  ): Promise<SkillOverviewResult> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);
    const totalSkillPoints = getTotalSkillPointsForLevel(profile.level);
    const spentSkillPoints = getSpentSkillPoints(state);
    const freeSkillPoints = Math.max(0, totalSkillPoints - spentSkillPoints);

    return {
      level: Math.max(1, profile.level),
      totalSkillPoints,
      spentSkillPoints,
      freeSkillPoints,
      skills: { ...state.skills },
      combatPower: calculatePlayerCombatPower(profile.level, state, undefined, nowMs),
    };
  }

  async upgradeSkill(
    groupJid: string,
    userJid: string,
    rawStat: string,
    amount = 1,
    nowMs: number = Date.now(),
  ): Promise<SkillUpgradeResult> {
    const key = rawStat.trim().toLowerCase() as SkillKey;
    if (!SKILL_KEYS.includes(key)) {
      throw new AppUserError("Stat tidak dikenal. Pilih salah satu: *str*, *agi*, *luk*, *int*, *cha*.");
    }
    if (!Number.isInteger(amount) || amount <= 0 || amount > MAX_SKILL_STAT) {
      throw new AppUserError(`Jumlah poin skill harus antara 1 sampai ${String(MAX_SKILL_STAT)}.`);
    }

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const totalSp = getTotalSkillPointsForLevel(profile.level);
      const spentSp = getSpentSkillPoints(state);
      const freeSp = Math.max(0, totalSp - spentSp);

      if (freeSp < amount) {
        throw new AppUserError(
          `Skill Point kamu tidak cukup! Sisa SP: *${String(freeSp)}* (naikkan level lewat *.levelup* untuk dapat +2 SP/level).`,
        );
      }

      const currentVal = state.skills[key];
      if (currentVal + amount > MAX_SKILL_STAT) {
        throw new AppUserError(
          `Stat *${key.toUpperCase()}* maksimal ${String(MAX_SKILL_STAT)} (saat ini: ${String(currentVal)}).`,
        );
      }

      const nextSkills: Record<SkillKey, number> = {
        ...state.skills,
        [key]: currentVal + amount,
      };
      const nextState = withSkills(state, nextSkills);

      await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: { rpgState: serializeRpgState(nextState) },
      });

      return {
        stat: key,
        statLabel: SKILL_SPECS[key].label,
        added: amount,
        newStatValue: nextState.skills[key],
        freeSkillPoints: freeSp - amount,
        combatPower: calculatePlayerCombatPower(profile.level, nextState, undefined, nowMs),
      };
    });
  }

  async resetSkills(groupJid: string, userJid: string): Promise<SkillResetResult> {
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const spentSp = getSpentSkillPoints(state);

      if (spentSp <= 0) {
        throw new AppUserError("Semua stat skill kamu masih 0, tidak perlu di-reset.");
      }

      if (profile.moneyBalance < SKILL_RESET_COST) {
        throw new AppUserError(
          `Biaya reset skill adalah *${formatRupiah(SKILL_RESET_COST)}*, dompetmu baru ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const nextState = withSkills(state, { str: 0, agi: 0, luk: 0, int: 0, cha: 0 });
      const res = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: SKILL_RESET_COST } },
        data: {
          moneyBalance: { decrement: SKILL_RESET_COST },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (res.count === 0) {
        throw new AppUserError("Saldo dompet tidak mencukupi untuk reset skill.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -SKILL_RESET_COST,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: "skill_reset",
        },
        tx,
      );

      return {
        costPaid: SKILL_RESET_COST,
        refundedPoints: spentSp,
        currentMoney: updated.moneyBalance,
      };
    });
  }

  // ======================== 3. LADANG & PASAR KOMODITAS ========================

  async getFarmOverview(
    groupJid: string,
    userJid: string,
    nowMs: number = Date.now(),
  ): Promise<FarmOverviewResult> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);
    const { quotes } = getCommodityMarketQuotesAt(nowMs);
    const priceById = new Map<string, bigint>(quotes.map((q) => [q.crop.id, q.price]));

    const plots = state.farm.plots.map((p) => {
      const spec = FARM_CROP_MAP.get(p.cropId);
      const remainingMs = Math.max(0, p.readyAt - nowMs);
      return {
        cropId: p.cropId,
        label: spec?.label ?? p.cropId,
        watered: p.watered,
        ready: remainingMs === 0,
        remainingMs,
      };
    });

    let estimatedSellTotal = 0n;
    const harvest = Object.entries(state.farm.harvest)
      .filter(([, qty]) => qty > 0)
      .map(([cropId, qty]) => {
        const spec = FARM_CROP_MAP.get(cropId);
        const unitPrice = priceById.get(cropId) ?? spec?.baseMarketPrice ?? 100_000n;
        const subtotal = unitPrice * BigInt(qty);
        estimatedSellTotal += subtotal;
        return {
          cropId,
          label: spec?.label ?? cropId,
          qty,
          unitPrice,
          subtotal,
        };
      });

    return {
      maxPlots: MAX_FARM_PLOTS,
      plots,
      harvest,
      estimatedSellTotal,
    };
  }

  async plantCrop(
    groupJid: string,
    userJid: string,
    rawCropId: string,
    quantity = 1,
    nowMs: number = Date.now(),
  ): Promise<PlantCropResult> {
    const crop = FARM_CROP_MAP.get(rawCropId.trim().toLowerCase());
    if (!crop) {
      const ids = FARM_CROP_CATALOG.map((c) => c.id).join(", ");
      throw new AppUserError(`Bibit "${rawCropId}" tidak dikenal. Bibit tersedia: ${ids}.`);
    }
    if (!Number.isInteger(quantity) || quantity <= 0 || quantity > MAX_FARM_PLOTS) {
      throw new AppUserError(`Jumlah petak tanam harus antara 1 sampai ${String(MAX_FARM_PLOTS)}.`);
    }

    const totalCost = crop.seedPrice * BigInt(quantity);
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const playerLevel = Math.max(1, profile.level);
      if (playerLevel < crop.minLevel) {
        throw new AppUserError(
          `Menanam *${crop.label}* membutuhkan minimal *Level ${String(crop.minLevel)}* (levelmu saat ini Lv.${String(playerLevel)}). Naikkan lewat *.levelup*!`,
        );
      }
      const state = parseRpgState(profile.rpgState);
      const freeSlots = MAX_FARM_PLOTS - state.farm.plots.length;

      if (freeSlots < quantity) {
        throw new AppUserError(
          `Petak ladang kosong hanya *${String(freeSlots)}* dari ${String(MAX_FARM_PLOTS)}. Panen dulu lewat *.panenladang*!`,
        );
      }
      if (profile.moneyBalance < totalCost) {
        throw new AppUserError(
          `Uang dompet kurang! Biaya ${String(quantity)}x bibit ${crop.label} = *${formatRupiah(totalCost)}*, dompetmu ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const growMs = crop.growMinutes * 60 * 1000;
      const newPlots: FarmPlotState[] = [...state.farm.plots];
      for (let i = 0; i < quantity; i += 1) {
        newPlots.push({
          cropId: crop.id,
          plantedAt: nowMs,
          readyAt: nowMs + growMs,
          watered: false,
        });
      }

      const nextState = withFarm(state, { plots: newPlots, harvest: state.farm.harvest });
      const res = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: totalCost } },
        data: {
          moneyBalance: { decrement: totalCost },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (res.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup untuk membeli bibit.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -totalCost,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `farm_plant_${crop.id}`,
        },
        tx,
      );

      return {
        crop,
        plantedCount: quantity,
        totalCost,
        currentMoney: updated.moneyBalance,
        usedPlots: nextState.farm.plots.length,
        maxPlots: MAX_FARM_PLOTS,
      };
    });
  }

  async waterFarm(
    groupJid: string,
    userJid: string,
    nowMs: number = Date.now(),
  ): Promise<WaterFarmResult> {
    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);

      let wateredCount = 0;
      const nextPlots = state.farm.plots.map((p) => {
        if (!p.watered && p.readyAt > nowMs) {
          wateredCount += 1;
          const remaining = p.readyAt - nowMs;
          const reduced = Math.floor((remaining * (100 - FARM_WATER_SPEEDUP_PERCENT)) / 100);
          return { ...p, watered: true, readyAt: nowMs + reduced };
        }
        return p;
      });

      if (wateredCount === 0) {
        throw new AppUserError(
          "Tidak ada tanaman yang perlu disiram (semua sudah disiram, sudah siap panen, atau ladang kosong).",
        );
      }

      const xpGained = applyXpMultipliers(
        25 * wateredCount,
        state.skills.int,
        isBuffActive(state, "ramuanxp", nowMs),
        groupJid,
        nowMs,
      );
      const nextState = withFarm(state, { plots: nextPlots, harvest: state.farm.harvest });

      await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          experience: { increment: xpGained },
          rpgState: serializeRpgState(nextState),
        },
      });

      return { wateredCount, xpGained };
    });
  }

  async harvestFarm(
    groupJid: string,
    userJid: string,
    nowMs: number = Date.now(),
  ): Promise<HarvestFarmResult> {
    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);

      const remainingPlots: FarmPlotState[] = [];
      const yielded: Record<string, number> = {};
      let harvestedPlots = 0;

      const hujanSuburActive = isFlashWeatherActive(groupJid, "hujan_subur", nowMs);
      for (const plot of state.farm.plots) {
        if (plot.readyAt <= nowMs) {
          harvestedPlots += 1;
          const spec = FARM_CROP_MAP.get(plot.cropId);
          const rawQty = spec
            ? this.random.intBetween(spec.minYield, spec.maxYield)
            : 3;
          const baseQty = hujanSuburActive ? Math.ceil(rawQty * 1.5) : rawQty;
          const extraLuckChance = Math.min(0.6, state.skills.luk * 0.02);
          const bonus = this.random.chance(extraLuckChance) ? 1 : 0;
          yielded[plot.cropId] = (yielded[plot.cropId] ?? 0) + baseQty + bonus;
        } else {
          remainingPlots.push(plot);
        }
      }

      if (harvestedPlots === 0) {
        throw new AppUserError(
          "Belum ada tanaman yang siap dipanen! Cek waktu tumbuh di *.ladang* atau percepat dengan *.siram*.",
        );
      }

      const nextHarvest: Record<string, number> = { ...state.farm.harvest };
      for (const [cropId, qty] of Object.entries(yielded)) {
        nextHarvest[cropId] = (nextHarvest[cropId] ?? 0) + qty;
      }

      const baseHarvestXp = hujanSuburActive ? 55 * harvestedPlots : 40 * harvestedPlots;
      const xpGained = applyXpMultipliers(
        baseHarvestXp,
        state.skills.int,
        isBuffActive(state, "ramuanxp", nowMs),
        groupJid,
        nowMs,
      );
      const nextState = withFarm(state, { plots: remainingPlots, harvest: nextHarvest });

      await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          experience: { increment: xpGained },
          rpgState: serializeRpgState(nextState),
        },
      });

      return { harvestedPlots, yielded, xpGained };
    });
  }

  getCommodityMarket(nowMs: number = Date.now()): {
    quotes: CommodityQuote[];
    nextRefreshMs: number;
  } {
    return getCommodityMarketQuotesAt(nowMs);
  }

  async sellAllHarvest(
    groupJid: string,
    userJid: string,
    nowMs: number = Date.now(),
  ): Promise<SellHarvestResult> {
    const { quotes } = getCommodityMarketQuotesAt(nowMs);
    const priceById = new Map<string, bigint>(quotes.map((q) => [q.crop.id, q.price]));
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const entries = Object.entries(state.farm.harvest).filter(([, qty]) => qty > 0);

      if (entries.length === 0) {
        throw new AppUserError(
          "Gudang hasil panen ladangmu kosong! Tanam dulu lewat *.tanam <bibit>* lalu *.panenladang*.",
        );
      }

      let baseTotal = 0n;
      const itemsSold: { cropId: string; label: string; qty: number; subtotal: bigint }[] = [];
      for (const [cropId, qty] of entries) {
        const spec = FARM_CROP_MAP.get(cropId);
        const unitPrice = priceById.get(cropId) ?? spec?.baseMarketPrice ?? 100_000n;
        const subtotal = unitPrice * BigInt(qty);
        baseTotal += subtotal;
        itemsSold.push({
          cropId,
          label: spec?.label ?? cropId,
          qty,
          subtotal,
        });
      }

      const chaBonusPercent = Math.min(30, Math.round(state.skills.cha * 1.5));
      const buffBonusPercent = isBuffActive(state, "jimatcuan", nowMs) ? 25 : 0;
      const grossBeforeTax = applyPrestigeMoneyBoost(
        (baseTotal * BigInt(100 + chaBonusPercent + buffBonusPercent)) / 100n,
        state.prestige,
      );
      const marketTaxAmount = computeMarketFee(grossBeforeTax, COMMODITY_MARKET_TAX_BPS);
      const netProceeds =
        grossBeforeTax > marketTaxAmount ? grossBeforeTax - marketTaxAmount : 0n;
      const totalReceived = clampMoneyCredit(profile.moneyBalance, netProceeds);

      const nextState = withFarm(state, { plots: state.farm.plots, harvest: {} });
      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          moneyBalance: { increment: totalReceived },
          totalMoneyEarned: { increment: totalReceived },
          rpgState: serializeRpgState(nextState),
        },
      });

      await creditTreasuryInTx(tx, groupJid, marketTaxAmount);

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_EARN,
          amount: totalReceived,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `farm_sell_all:tax_${marketTaxAmount.toString()}`,
        },
        tx,
      );

      return {
        itemsSold,
        baseTotal,
        chaBonusPercent,
        buffBonusPercent,
        marketTaxAmount,
        totalReceived,
        currentMoney: updated.moneyBalance,
      };
    });
  }

  // ======================== 4. BLACK MARKET BUFFS ========================

  async getBlackMarketOverview(
    groupJid: string,
    userJid: string,
    nowMs: number = Date.now(),
  ): Promise<BlackMarketOverviewResult> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);
    const discountActive = isFlashWeatherActive(groupJid, "diskon_bm", nowMs);
    const items = BLACK_MARKET_CATALOG.map((spec) => ({
      spec: discountActive ? { ...spec, price: (spec.price * 75n) / 100n } : spec,
      ownedQty: state.items[spec.itemKey] ?? 0,
      activeRemainingMs: Math.max(0, state.buffs[spec.id] - nowMs),
    }));
    return { items, currentMoney: profile.moneyBalance };
  }

  async buyBlackMarketBuff(
    groupJid: string,
    userJid: string,
    rawBuffId: string,
    quantity = 1,
  ): Promise<BuyBuffResult> {
    const res = await this.buyBlackMarketBuffBatch(groupJid, userJid, [
      { buffId: rawBuffId, quantity },
    ]);
    const item = res.items[0];
    if (!item) {
      throw new AppUserError("Item Black Market tidak ditemukan.");
    }
    return {
      spec: item.spec,
      quantity: item.quantity,
      totalCost: res.totalCost,
      ownedAfter: item.ownedAfter,
      currentMoney: res.currentMoney,
    };
  }

  async buyBlackMarketBuffBatch(
    groupJid: string,
    userJid: string,
    requests: readonly BatchBuffRequest[],
  ): Promise<BuyBuffBatchResult> {
    if (requests.length === 0) {
      throw new AppUserError("Masukkan minimal 1 item Black Market yang ingin dibeli.");
    }

    const aggregated = new Map<BuffKey, { spec: BlackMarketBuffSpec; quantity: number }>();
    for (const req of requests) {
      const key = req.buffId.trim().toLowerCase() as BuffKey;
      const spec = BLACK_MARKET_MAP.get(key);
      if (!spec) {
        const ids = BUFF_KEYS.join(", ");
        throw new AppUserError(
          `Item Black Market "${req.buffId}" tidak ditemukan. Pilihan: ${ids}.`,
        );
      }
      if (!Number.isInteger(req.quantity) || req.quantity <= 0 || req.quantity > 10) {
        throw new AppUserError("Jumlah pembelian item Black Market harus antara 1 sampai 10.");
      }

      const prev = aggregated.get(key);
      const nextQty = (prev?.quantity ?? 0) + req.quantity;
      if (nextQty > 10) {
        throw new AppUserError(
          `Total pembelian *${spec.label}* dalam 1 transaksi maksimal 10.`,
        );
      }
      aggregated.set(key, { spec, quantity: nextQty });
    }

    const orderList = Array.from(aggregated.values());
    const discountActive = isFlashWeatherActive(groupJid, "diskon_bm");
    let totalCost = 0n;
    const itemDeltas: Record<string, number> = {};
    const unitPriceBySpec = new Map<BuffKey, bigint>();
    for (const entry of orderList) {
      const unitPrice = discountActive ? (entry.spec.price * 75n) / 100n : entry.spec.price;
      unitPriceBySpec.set(entry.spec.id, unitPrice);
      totalCost += unitPrice * BigInt(entry.quantity);
      itemDeltas[entry.spec.itemKey] = entry.quantity;
    }

    const correlationId = generateCorrelationId();
    const note =
      orderList.length === 1 && orderList[0]
        ? `bm_buy_${orderList[0].spec.id}`
        : `bm_buy_batch:${orderList.map((o) => `${o.spec.id}x${String(o.quantity)}`).join(",")}`;

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      if (profile.moneyBalance < totalCost) {
        const summary = orderList.map((o) => `${String(o.quantity)}x ${o.spec.label}`).join(", ");
        throw new AppUserError(
          `Uang dompet kurang! Harga ${summary} = *${formatRupiah(totalCost)}*, dompetmu ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const state = parseRpgState(profile.rpgState);
      const nextState = withItemsDelta(state, itemDeltas);
      const res = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: totalCost } },
        data: {
          moneyBalance: { decrement: totalCost },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (res.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup untuk transaksi Black Market.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -totalCost,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note,
        },
        tx,
      );

      return {
        items: orderList.map((entry) => {
          const effectiveUnit = unitPriceBySpec.get(entry.spec.id) ?? entry.spec.price;
          return {
            spec: discountActive ? { ...entry.spec, price: effectiveUnit } : entry.spec,
            quantity: entry.quantity,
            subtotalCost: effectiveUnit * BigInt(entry.quantity),
            ownedAfter: nextState.items[entry.spec.itemKey] ?? 0,
          };
        }),
        totalCost,
        currentMoney: updated.moneyBalance,
      };
    });
  }

  async useBlackMarketBuff(
    groupJid: string,
    userJid: string,
    rawBuffId: string,
    nowMs: number = Date.now(),
  ): Promise<UseBuffResult> {
    const res = await this.useBlackMarketBuffBatch(groupJid, userJid, rawBuffId, 1, nowMs);
    const first = res.activated[0];
    if (!first) {
      throw new AppUserError("Gagal mengaktifkan buff.");
    }
    return {
      spec: first.spec,
      remainingOwned: first.remainingOwned,
      activeRemainingMs: first.activeRemainingMs,
    };
  }

  async useBlackMarketBuffBatch(
    groupJid: string,
    userJid: string,
    rawTarget: string,
    requestedCount: number | "all" = 1,
    nowMs: number = Date.now(),
  ): Promise<UseBuffBatchResult> {
    if (
      requestedCount !== "all" &&
      (!Number.isInteger(requestedCount) || requestedCount <= 0 || requestedCount > 50)
    ) {
      throw new AppUserError("Jumlah pemakaian buff harus antara 1 sampai 50 atau 'all'.");
    }

    const normalizedTarget = rawTarget.trim().toLowerCase();
    const isAllTarget = normalizedTarget === "all" || normalizedTarget === "semua";
    let singleSpec: BlackMarketBuffSpec | undefined;
    if (!isAllTarget) {
      singleSpec = BLACK_MARKET_MAP.get(normalizedTarget as BuffKey);
      if (!singleSpec) {
        const ids = BUFF_KEYS.join(", ");
        throw new AppUserError(`Buff "${rawTarget}" tidak dikenal. Pilihan: ${ids}, atau all.`);
      }
    }

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      let nextState = parseRpgState(profile.rpgState);
      const candidates = singleSpec ? [singleSpec] : BLACK_MARKET_CATALOG;
      const activated: UseBuffBatchResult["activated"] = [];
      const skippedMaxed: BlackMarketBuffSpec[] = [];

      for (const spec of candidates) {
        const owned = nextState.items[spec.itemKey] ?? 0;
        if (owned <= 0) {
          if (singleSpec) {
            throw new AppUserError(
              `Kamu belum punya *${spec.label}*! Beli dulu di *.belibuff ${spec.id}*.`,
            );
          }
          continue;
        }

        let curUntil = nextState.buffs[spec.id];
        if (Math.max(0, curUntil - nowMs) >= BUFF_MAX_STACK_MS) {
          if (singleSpec) {
            throw new AppUserError(
              `*${spec.label}* sudah aktif di durasi maksimal (6 jam). Pakai lagi nanti setelah durasinya turun!`,
            );
          }
          skippedMaxed.push(spec);
          continue;
        }

        const maxAllowed = requestedCount === "all" ? owned : Math.min(owned, requestedCount);
        let usedCount = 0;
        while (usedCount < maxAllowed && curUntil - nowMs < BUFF_MAX_STACK_MS) {
          const baseStart = Math.max(nowMs, curUntil);
          curUntil = Math.min(nowMs + BUFF_MAX_STACK_MS, baseStart + BUFF_DURATION_MS);
          usedCount += 1;
        }

        if (usedCount <= 0) {
          skippedMaxed.push(spec);
          continue;
        }

        nextState = withBuffUntil(
          withItemDelta(nextState, spec.itemKey, -usedCount),
          spec.id,
          curUntil,
        );
        const activeRemainingMs = Math.max(0, curUntil - nowMs);
        activated.push({
          spec,
          usedCount,
          remainingOwned: nextState.items[spec.itemKey] ?? 0,
          activeRemainingMs,
          reachedCap: activeRemainingMs >= BUFF_MAX_STACK_MS,
        });
      }

      if (activated.length === 0) {
        if (skippedMaxed.length > 0) {
          throw new AppUserError(
            "Semua buff yang kamu punya sudah mencapai batas durasi maksimal (6 jam).",
          );
        }
        throw new AppUserError(
          "Stok buff di tas kamu masih kosong! Beli dulu di *.blackmarket* atau *.belibuff all*.",
        );
      }

      await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: { rpgState: serializeRpgState(nextState) },
      });

      return { activated, skippedMaxed };
    });
  }

  // ======================== 5. SAYEMBARA BURONAN (BOUNTY) ========================

  async postBounty(
    groupJid: string,
    posterJid: string,
    targetJid: string,
    amount: bigint,
    nowMs: number = Date.now(),
  ): Promise<PostBountyResult> {
    await this.hydrateGroupBountyState(groupJid);
    await this.sweepAndRefundExpiredBounties(groupJid, nowMs);
    this.sweepBounties(nowMs);
    const normPoster = normalizeUserJid(posterJid);
    const normTarget = normalizeUserJid(targetJid);
    if (!normPoster || !normTarget || normPoster === normTarget) {
      throw new AppUserError("Tidak bisa memasang sayembara buronan pada diri sendiri.");
    }
    if (amount < BOUNTY_MIN_AMOUNT || amount > BOUNTY_MAX_AMOUNT) {
      throw new AppUserError(
        `Nominal sayembara harus antara *${formatRupiah(BOUNTY_MIN_AMOUNT)}* sampai *${formatRupiah(BOUNTY_MAX_AMOUNT)}*.`,
      );
    }

    const groupBoard = this.bountiesByGroup.get(groupJid) ?? new Map<string, BountyEntry>();
    if (!groupBoard.has(normTarget) && groupBoard.size >= MAX_BOUNTIES_PER_GROUP) {
      throw new AppUserError(
        `Papan buronan grup sudah penuh (${String(MAX_BOUNTIES_PER_GROUP)} target). Buru buronan yang ada dulu!`,
      );
    }

    const correlationId = generateCorrelationId();

    const result = await this.db.$transaction(async (tx) => {
      const poster = await this.profileRepo.findOrCreate(groupJid, normPoster, tx);
      if (poster.moneyBalance < amount) {
        throw new AppUserError(
          `Uang dompet kurang! Butuh *${formatRupiah(amount)}*, dompetmu ${formatRupiah(poster.moneyBalance)}.`,
        );
      }

      const debit = await tx.groupMemberProfile.updateMany({
        where: { id: poster.id, moneyBalance: { gte: amount } },
        data: { moneyBalance: { decrement: amount } },
      });
      if (debit.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup untuk memasang bounty.");
      }

      const updatedPoster = await tx.groupMemberProfile.findUniqueOrThrow({
        where: { id: poster.id },
      });
      await this.txRepo.create(
        {
          profileId: poster.id,
          groupJid,
          userJid: normPoster,
          targetUserJid: normTarget,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -amount,
          balanceBefore: poster.moneyBalance,
          balanceAfter: updatedPoster.moneyBalance,
          correlationId,
          note: "bounty_post",
        },
        tx,
      );

      const existing = groupBoard.get(normTarget);
      const nextContributors: Record<string, string> = existing?.contributors
        ? { ...existing.contributors }
        : existing?.lastPosterJid
          ? { [existing.lastPosterJid]: existing.amount.toString() }
          : {};
      const prevPosterContrib = nextContributors[normPoster]
        ? BigInt(nextContributors[normPoster])
        : 0n;
      nextContributors[normPoster] = (prevPosterContrib + amount).toString();

      const nextEntry: BountyEntry = existing
        ? {
            ...existing,
            amount: minBigInt(MAX_SAFE_MONEY_BIGINT, existing.amount + amount),
            postersCount: existing.postersCount + 1,
            lastPosterJid: normPoster,
            contributors: nextContributors,
            expiresAt: nowMs + BOUNTY_TTL_MS,
          }
        : {
            groupJid,
            targetJid: normTarget,
            amount,
            postersCount: 1,
            lastPosterJid: normPoster,
            contributors: nextContributors,
            createdAt: nowMs,
            expiresAt: nowMs + BOUNTY_TTL_MS,
          };

      groupBoard.set(normTarget, nextEntry);
      this.bountiesByGroup.set(groupJid, groupBoard);
      evictOldestIfNeeded(this.bountiesByGroup, MAX_ACTIVE_GROUPS);

      return {
        targetJid: normTarget,
        addedAmount: amount,
        totalBounty: nextEntry.amount,
        posterMoney: updatedPoster.moneyBalance,
        expiresAt: nextEntry.expiresAt,
      };
    });

    await this.persistGroupBountyState(groupJid);
    return result;
  }

  listBounties(groupJid: string, nowMs: number = Date.now()): BountyEntry[] {
    this.sweepBounties(nowMs);
    const board = this.bountiesByGroup.get(groupJid);
    if (!board || board.size === 0) return [];
    return Array.from(board.values()).sort((a, b) =>
      a.amount === b.amount ? b.expiresAt - a.expiresAt : a.amount < b.amount ? 1 : -1,
    );
  }

  async loadBounties(groupJid: string, nowMs: number = Date.now()): Promise<BountyEntry[]> {
    await this.hydrateGroupBountyState(groupJid);
    await this.sweepAndRefundExpiredBounties(groupJid, nowMs);
    const changed = this.sweepBounties(nowMs);
    if (changed) {
      await this.persistGroupBountyState(groupJid);
    }
    return this.listBounties(groupJid, nowMs);
  }

  async huntBounty(
    groupJid: string,
    hunterJid: string,
    targetJid: string,
    nowMs: number = Date.now(),
  ): Promise<HuntBountyResult> {
    await this.hydrateGroupBountyState(groupJid);
    await this.sweepAndRefundExpiredBounties(groupJid, nowMs);
    const expiredChanged = this.sweepBounties(nowMs);
    if (expiredChanged) {
      await this.persistGroupBountyState(groupJid);
    }
    const normHunter = normalizeUserJid(hunterJid);
    const normTarget = normalizeUserJid(targetJid);
    if (!normHunter || !normTarget || normHunter === normTarget) {
      throw new AppUserError("Tidak bisa memburu diri sendiri!");
    }

    const board = this.bountiesByGroup.get(groupJid);
    const entry = board?.get(normTarget);
    if (!entry || entry.expiresAt <= nowMs) {
      throw new AppUserError(
        "Target tersebut tidak sedang menjadi buronan. Cek daftar aktif di *.listbounty*.",
      );
    }

    const correlationId = generateCorrelationId();

    const huntResult = await this.db.$transaction(async (tx) => {
      const hunter = await this.profileRepo.findOrCreate(groupJid, normHunter, tx);
      const target = await this.profileRepo.findOrCreate(groupJid, normTarget, tx);
      const hunterState = parseRpgState(hunter.rpgState);
      const targetState = parseRpgState(target.rpgState);

      const jailRem = getRemainingJailMs(hunterState, nowMs);
      if (jailRem > 0) {
        throw new AppUserError(
          `Kamu sedang di penjara (*${formatRemainingDuration(jailRem)}*)! Tidak bisa berburu bounty.`,
        );
      }
      const ugdRem = getRemainingUgdMs(hunterState, nowMs);
      if (ugdRem > 0) {
        throw new AppUserError(
          `Kamu sedang di UGD (*${formatRemainingDuration(ugdRem)}*)! Pulih dulu sebelum berburu.`,
        );
      }
      if (hunterState.hp < WORLD_BOSS_MIN_HP) {
        throw new AppUserError(
          `HP terlalu rendah (${String(hunterState.hp)}/${String(MAX_PLAYER_HP)})! Ketik *.heal* dulu.`,
        );
      }

      const cdRem = getRemainingCooldownMs(hunterState, "bounty_hunt", BOUNTY_HUNT_COOLDOWN_MS, nowMs);
      if (cdRem > 0) {
        throw new AppUserError(
          `Tunggu *${formatRemainingDuration(cdRem)}* lagi sebelum berburu buronan berikutnya.`,
        );
      }

      const hunterBase =
        calculatePlayerCombatPower(hunter.level, hunterState, undefined, nowMs) +
        hunterState.skills.agi * 10;
      const targetRaw = calculatePlayerCombatPower(target.level, targetState, undefined, nowMs);
      const targetFortressRaw = Math.round(targetRaw * getArmorFortressPvpMult(targetState));
      const targetBase = isBuffActive(targetState, "perisaibaja", nowMs)
        ? Math.round(targetFortressRaw * 1.25)
        : targetFortressRaw;

      const hunterRoll = hunterBase + this.random.intBetween(20, 120);
      const targetRoll = targetBase + this.random.intBetween(15, 115);
      const won = hunterRoll >= targetRoll;

      if (won) {
        board?.delete(normTarget);
        const taxPaid = percentOfBigInt(entry.amount, BOUNTY_TAX_PERCENT);
        const netRaw = entry.amount - taxPaid;
        const netReward = clampMoneyCredit(hunter.moneyBalance, netRaw);
        const xpGained = applyXpMultipliers(
          120,
          hunterState.skills.int,
          isBuffActive(hunterState, "ramuanxp", nowMs),
          groupJid,
          nowMs,
        );

        const nextHunterState = withUpdatedCooldown(hunterState, "bounty_hunt", nowMs);
        const updatedHunter = await tx.groupMemberProfile.update({
          where: { id: hunter.id },
          data: {
            moneyBalance: { increment: netReward },
            totalMoneyEarned: { increment: netReward },
            experience: { increment: xpGained },
            rpgState: serializeRpgState(nextHunterState),
          },
        });

        await this.txRepo.create(
          {
            profileId: hunter.id,
            groupJid,
            userJid: normHunter,
            targetUserJid: normTarget,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.RPG_EARN,
            amount: netReward,
            balanceBefore: hunter.moneyBalance,
            balanceAfter: updatedHunter.moneyBalance,
            correlationId,
            note: "bounty_claim",
          },
          tx,
        );

        if (tx.tenantGroup && taxPaid > 0n) {
          const tenant = await tx.tenantGroup.findUnique({ where: { groupJid } });
          if (tenant) {
            const curTreasury = tenant.treasuryBalance;
            await tx.tenantGroup.update({
              where: { groupJid },
              data: {
                treasuryBalance: minBigInt(
                  MAX_SAFE_MONEY_BIGINT,
                  (curTreasury > 0n ? curTreasury : DEFAULT_GROUP_TREASURY) + taxPaid,
                ),
              },
            });
          }
        }

        const targetProtectedByBpjs = isInsuranceActive(targetState, "bpjs", nowMs);
        let targetSentToUgd = false;
        if (!targetProtectedByBpjs) {
          targetSentToUgd = true;
          const nextTargetState = withUgdUntil(
            withHp(targetState, Math.max(15, targetState.hp - 25)),
            nowMs + BOUNTY_UGD_MS,
          );
          await tx.groupMemberProfile.update({
            where: { id: target.id },
            data: { rpgState: serializeRpgState(nextTargetState) },
          });
        }

        return {
          won: true,
          hunterJid: normHunter,
          targetJid: normTarget,
          hunterPower: hunterRoll,
          targetPower: targetRoll,
          grossBounty: entry.amount,
          netReward,
          taxPaid,
          xpGained,
          targetSentToUgd,
          targetProtectedByBpjs,
          hunterHpAfter: hunterState.hp,
          failPenaltyPaid: 0n,
          hunterMoneyAfter: updatedHunter.moneyBalance,
        };
      }

      // Target escaped! Denda proporsional (8% nilai bounty, range 500rb - 5jt) + ATM fallback
      const rawPenalty = maxBigInt(
        BOUNTY_FAIL_PENALTY,
        minBigInt(BOUNTY_FAIL_MAX_PENALTY, percentOfBigInt(entry.amount, BOUNTY_FAIL_PENALTY_PERCENT)),
      );
      const walletPenalty = minBigInt(hunter.moneyBalance, rawPenalty);
      const bankPenalty = minBigInt(hunter.bankBalance, rawPenalty - walletPenalty);
      const failPenaltyPaid = walletPenalty + bankPenalty;
      const hunterHpAfter = Math.max(5, hunterState.hp - 15);
      const nextHunterState = withUpdatedCooldown(
        withHp(hunterState, hunterHpAfter),
        "bounty_hunt",
        nowMs,
      );

      const updatedHunter = await tx.groupMemberProfile.update({
        where: { id: hunter.id },
        data: {
          ...(walletPenalty > 0n ? { moneyBalance: { decrement: walletPenalty } } : {}),
          ...(bankPenalty > 0n ? { bankBalance: { decrement: bankPenalty } } : {}),
          experience: { increment: 25 },
          rpgState: serializeRpgState(nextHunterState),
        },
      });

      if (walletPenalty > 0n) {
        await this.txRepo.create(
          {
            profileId: hunter.id,
            groupJid,
            userJid: normHunter,
            targetUserJid: normTarget,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.RPG_LOSS,
            amount: -walletPenalty,
            balanceBefore: hunter.moneyBalance,
            balanceAfter: updatedHunter.moneyBalance,
            correlationId,
            note: "bounty_hunt_fail",
          },
          tx,
        );
      }
      if (bankPenalty > 0n) {
        await this.txRepo.create(
          {
            profileId: hunter.id,
            groupJid,
            userJid: normHunter,
            targetUserJid: normTarget,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.RPG_LOSS,
            amount: -bankPenalty,
            balanceBefore: hunter.bankBalance,
            balanceAfter: updatedHunter.bankBalance,
            correlationId,
            note: "bounty_hunt_fail_atm",
          },
          tx,
        );
      }

      return {
        won: false,
        hunterJid: normHunter,
        targetJid: normTarget,
        hunterPower: hunterRoll,
        targetPower: targetRoll,
        grossBounty: entry.amount,
        netReward: 0n,
        taxPaid: 0n,
        xpGained: 25,
        targetSentToUgd: false,
        targetProtectedByBpjs: false,
        hunterHpAfter,
        failPenaltyPaid,
        hunterMoneyAfter: updatedHunter.moneyBalance,
      };
    });

    if (huntResult.won) {
      if (board?.size === 0) {
        this.bountiesByGroup.delete(groupJid);
      }
      await this.persistGroupBountyState(groupJid);
    }

    return huntResult;
  }

  private sweepBosses(nowMs: number): boolean {
    let changed = false;
    for (const [gJid, boss] of this.activeBossByGroup.entries()) {
      if (boss.expiresAt <= nowMs || boss.currentHp <= 0) {
        if (boss.currentHp > 0 && boss.damageByUser.size > 0) {
          this.pushBossHistory(gJid, {
            bossId: boss.spec.id,
            bossName: boss.spec.name,
            maxHp: boss.spec.maxHp,
            remainingHp: boss.currentHp,
            outcome: "escaped",
            defeatedAt: nowMs,
            finisherJid: null,
            rankings: buildDamageRankings(boss.damageByUser),
          });
        }
        this.activeBossByGroup.delete(gJid);
        changed = true;
      }
    }
    for (const [gJid, until] of this.bossRespawnAtByGroup.entries()) {
      if (until <= nowMs) {
        this.bossRespawnAtByGroup.delete(gJid);
        changed = true;
      }
    }
    return changed;
  }

  private async sweepAndRefundExpiredBounties(groupJid: string, nowMs: number): Promise<void> {
    const board = this.bountiesByGroup.get(groupJid);
    if (!board || board.size === 0) return;

    const expiredEntries: BountyEntry[] = [];
    for (const [target, entry] of board.entries()) {
      if (entry.expiresAt <= nowMs) {
        expiredEntries.push(entry);
        board.delete(target);
      }
    }
    if (expiredEntries.length === 0) return;

    if (board.size === 0) {
      this.bountiesByGroup.delete(groupJid);
    }

    const refundsByUser = new Map<string, bigint>();
    for (const entry of expiredEntries) {
      const contributors =
        entry.contributors && Object.keys(entry.contributors).length > 0
          ? entry.contributors
          : entry.lastPosterJid
            ? { [entry.lastPosterJid]: entry.amount.toString() }
            : {};
      for (const [posterJid, rawAmount] of Object.entries(contributors)) {
        const contrib = /^\d+$/.test(rawAmount) ? BigInt(rawAmount) : 0n;
        const refund = percentOfBigInt(contrib, BOUNTY_EXPIRE_REFUND_PERCENT);
        if (posterJid.length > 0 && refund > 0n) {
          refundsByUser.set(posterJid, (refundsByUser.get(posterJid) ?? 0n) + refund);
        }
      }
    }

    if (refundsByUser.size > 0) {
      const correlationId = generateCorrelationId();
      await this.db.$transaction(async (tx) => {
        for (const [posterJid, refundAmount] of refundsByUser.entries()) {
          const profile = await this.profileRepo.findOrCreate(groupJid, posterJid, tx);
          const credit = clampMoneyCredit(profile.moneyBalance, refundAmount);
          if (credit <= 0n) continue;
          const updated = await tx.groupMemberProfile.update({
            where: { id: profile.id },
            data: { moneyBalance: { increment: credit } },
          });
          await this.txRepo.create(
            {
              profileId: profile.id,
              groupJid,
              userJid: posterJid,
              asset: MemberTransactionAsset.MONEY,
              type: MemberTransactionType.RPG_EARN,
              amount: credit,
              balanceBefore: profile.moneyBalance,
              balanceAfter: updated.moneyBalance,
              correlationId,
              note: "bounty_expired_refund",
            },
            tx,
          );
        }
      });
    }

    await this.persistGroupBountyState(groupJid);
  }

  private sweepBounties(nowMs: number): boolean {
    let changed = false;
    for (const [gJid, board] of this.bountiesByGroup.entries()) {
      for (const [target, entry] of board.entries()) {
        if (entry.expiresAt <= nowMs) {
          board.delete(target);
          changed = true;
        }
      }
      if (board.size === 0) {
        this.bountiesByGroup.delete(gJid);
        changed = true;
      }
    }
    return changed;
  }
}

export const raidFarmBuffBountyService = new RaidFarmBuffBountyService();
