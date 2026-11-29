import {
  MemberTransactionAsset,
  MemberTransactionType,
  type GroupMemberProfile,
} from "@prisma/client";

import { AppUserError } from "../../errors/appUserError";
import { GroupMemberProfileRepository } from "../../repositories/groupMemberProfile.repository";
import { GroupMemberTransactionRepository } from "../../repositories/groupMemberTransaction.repository";
import { prisma } from "../../repositories/prismaClient";
import {
  clampMoneyCredit,
  formatRemainingDuration,
  formatRupiah,
  scaleMoneyByLevel,
} from "../../utils/currency";
import { toWibDateKey } from "../../utils/wibDate";
import { applyGroupXpEvent } from "../group/groupXpEvent.cache";
import { isFlashWeatherActive } from "../group/groupFlashEvent.cache";
import { generateCorrelationId } from "../member/memberEconomy.service";
import { defaultRandom, type RandomProvider } from "../member/randomProvider";
import { HOURGLASS_USE_COOLDOWN_MS, INFINITE_RPG_COOLDOWNS_MS } from "./cooldownCatalog";
import { applyPrestigeMoneyBoost, applyPrestigeXpBoost } from "./careerPrestigeCatalog";
import {
  ALCHEMY_HOURGLASS_RESETTABLE,
  ALCHEMY_RECIPE_MAP,
  ALCHEMY_RECIPES,
  applyPetExpGain,
  applyPhonixActiveXpBonus,
  BOSS_FIGHT_SPECS,
  computeGearDurabilityWear,
  computeToolGatheringMoneyBonusPct,
  computeToolRepairQuote,
  COOK_RECIPES,
  COOK_RECIPE_MAP,
  CRATE_LOOT_SPECS,
  ENCHANT_ABUNDANT_EXTRA,
  ENCHANT_ABUNDANT_MONEY_PCT,
  ENCHANT_BOSS_SLAYER_PCT,
  ENCHANT_EXECUTIONER_CRIT,
  ENCHANT_EXECUTIONER_MONEY_PCT,
  ENCHANT_MIN_TOOL_LEVEL,
  ENCHANT_THORNS_BOSS_DMG_PCT,
  ENCHANT_TREASURE_BONUS,
  ENCHANT_VAMPIRIC_HEAL,
  ENCHANT_VEIN_BONUS,
  findToolEnchantSpec,
  formatToolEnchantTag,
  getNextPetEvolutionSpec,
  getPetDisplayName,
  getPetExpToNextLevel,
  getRamuanExpPerBottle,
  getToolEnchantsForTool,
  getToolUpgradeRequirements,
  isSoloEndgameBossId,
  KAPSUL_PET_EXP,
  MAX_PET_STAGE,
  MAX_TOOL_LEVEL,
  normalizeAlchemyItemId,
  normalizeBossFightId,
  normalizePetType,
  PET_CENTAUR_HUNGER_DISCOUNT,
  PET_CENTAUR_VANGUARD_POWER,
  PET_EGG_MAP,
  PET_EVOLUTION_PATHS,
  PET_EXPEDITION_DURATION_MS,
  PET_EXPEDITION_HUNGER_COST,
  PET_EXPEDITION_ZONE_MAP,
  PET_EXPEDITION_ZONES,
  PET_GRIFFIN_BOSS_MIT_PCT,
  PET_GRIFFIN_EXP_SUPPLY_BONUS,
  PET_KUCING_BOSS_DROP_BONUS,
  PET_KUCING_CRATE_BONUS,
  PET_KYUBI_ACTIVE_MONEY_PCT,
  PET_KYUBI_BOSS_MONEY_PCT,
  PET_KYUBI_EXP_MONEY_PCT,
  PET_LABELS,
  PET_NAGA_MINERAL_BONUS,
  PET_NAGA_POWER_MULT,
  PET_PHONIX_BOSS_MIT_PCT,
  PET_PHONIX_BOSS_XP_PCT,
  PET_PHONIX_EXP_XP_PCT,
  PET_SHOP_MAP,
  PET_SPECIES_PERKS,
  PET_TIER_WEIGHT,
  resolveCorruptionPetSynergy,
  resolveFatalHpSurvival,
  SHOP_CATALOG,
  SHOP_ITEM_MAP,
  SOLO_ENDGAME_BOSS_IDS,
  SOLO_ENDGAME_BOSS_SPECS,
  TOOL_ENCHANT_MATERIALS,
  TOOL_ENCHANT_MONEY_COST,
  TOOL_ENCHANT_TIER_LABELS,
  TOOL_SPECS,
  type AlchemyItemId,
  type BossFightId,
  type CorruptionPetSynergy,
  type PetEggTier,
} from "./rpgCatalog";
import {
  calculateFeaturedPetPower,
  clampPetStage,
  computeBossHpDamage,
  computeTeamPetSynergy,
  CRATE_TYPES,
  getFeaturedPet,
  getPetPowerMultiplier,
  getRemainingCooldownMs,
  getRemainingJailMs,
  getRemainingUgdMs,
  MAX_PET_LEVEL,
  MAX_PLAYER_HP,
  parseRpgState,
  PET_TYPES,
  resolveSetResonance,
  serializeRpgState,
  TOOL_TYPES,
  withClearedCooldown,
  withClearedUgd,
  withCrateDelta,
  withDailyShopCrateBuy,
  withHp,
  withItemDelta,
  withItemsDelta,
  withPetExpedition,
  withPetState,
  withToolsDurabilityDelta,
  withToolState,
  withUpdatedCooldown,
  type CrateType,
  type MemberRpgState,
  type PetEvolutionStage,
  type PetType,
  type ToolEnchantId,
  type ToolEnchantTier,
  type ToolType,
} from "./rpgState";

export { ENCHANT_MIN_TOOL_LEVEL, INFINITE_RPG_COOLDOWNS_MS, MAX_PET_LEVEL, MAX_PET_STAGE, MAX_TOOL_LEVEL };

const POTION_HEAL_AMOUNT = 40;
const MIN_HP_FOR_COMBAT = 25;
const MAX_OPEN_CRATE_BATCH = 10;
const MAX_SHOP_QTY = 500;
export const MAX_PET_CARE_BATCH = 500;
export const MAX_DAILY_SHOP_CRATE_BUY = 5;

export function getBossCooldownKey(bossId: BossFightId): string {
  return `fight_${bossId}`;
}

const ADVENTURE_ZONES = [
  "Hutan Kristal Abadi",
  "Reruntuhan Kerajaan Nusantara",
  "Lembah Naga Terlarang",
  "Gua Zamrud Selatan",
  "Pulau Harta Karun Emas",
  "Puncak Gunung Awan",
] as const;

export interface InventorySnapshot {
  hp: number;
  maxHp: number;
  level: number;
  moneyBalance: bigint;
  bankBalance: bigint;
  ugdRemainingMs: number;
  tools: {
    id: ToolType;
    label: string;
    level: number;
    durability: number;
    enchantTag?: string;
    enchantEffect?: string | null;
  }[];
  crates: { id: CrateType; count: number }[];
  items: { id: string; label: string; count: number; sellPrice: bigint }[];
}

export interface PetPenSnapshot {
  pets: {
    id: PetType;
    label: string;
    baseLabel: string;
    level: number;
    stage: PetEvolutionStage;
    exp: number;
    neededExp: number;
    hunger: number;
    power: number;
    perkTitle: string;
    perkSummary: string;
    nextEvoName: string | null;
    nextEvoMinLevel: number | null;
    readyToEvolve: boolean;
  }[];
  foodCount: number;
  elixirCount: number;
  corruptionSynergy: CorruptionPetSynergy;
  expedition: {
    pet: PetType;
    petLabel: string;
    zoneName: string;
    remainingMs: number;
    ready: boolean;
  } | null;
}

export interface PetEvolutionOverviewEntry {
  id: PetType;
  owned: boolean;
  level: number;
  stage: PetEvolutionStage;
  currentName: string;
  currentPower: number;
  perkTitle: string;
  currentPerk: string;
  stages: {
    stage: PetEvolutionStage;
    name: string;
    minPetLevel: number;
    costMoney: bigint;
    materials: Record<string, number>;
    powerMultiplier: number;
    perkSummary: string;
  }[];
  nextStage: {
    stage: PetEvolutionStage;
    name: string;
    minPetLevel: number;
    costMoney: bigint;
    materials: Record<string, number>;
    readyByLevel: boolean;
    readyAllRequirements: boolean;
  } | null;
}

export interface PetEvolutionOverviewResult {
  moneyBalance: bigint;
  items: Record<string, number>;
  entries: PetEvolutionOverviewEntry[];
}

export interface PetEvolutionResult {
  pet: PetType;
  oldName: string;
  newName: string;
  oldStage: PetEvolutionStage;
  newStage: PetEvolutionStage;
  petLevel: number;
  oldPower: number;
  newPower: number;
  perkTitle: string;
  perkSummary: string;
  moneySpent: bigint;
  materialsSpent: Record<string, number>;
  xpGained: number;
  currentMoney: bigint;
}

export interface PetAdoptResult {
  pet: PetType;
  petLabel: string;
  pricePaid: bigint;
  xpGained: number;
  currentMoney: bigint;
}

export interface PetEggHatchResult {
  tier: PetEggTier;
  eggLabel: string;
  pricePaid: bigint;
  pet: PetType;
  petLabel: string;
  outcome: "unlocked" | "leveled_up" | "max_compensated";
  oldLevel: number;
  newLevel: number;
  bonusItems: Record<string, number>;
  xpGained: number;
  currentMoney: bigint;
}

export interface PetExpeditionStatus {
  active: {
    pet: PetType;
    petLabel: string;
    petLevel: number;
    zoneName: string;
    remainingMs: number;
    ready: boolean;
  } | null;
  ownedPets: { id: PetType; label: string; level: number; hunger: number }[];
}

export interface PetExpeditionStartResult {
  pet: PetType;
  petLabel: string;
  petLevel: number;
  zoneName: string;
  durationMs: number;
  hungerAfter: number;
}

export interface PetExpeditionClaimResult {
  pet: PetType;
  petLabel: string;
  zoneName: string;
  moneyGained: bigint;
  xpGained: number;
  itemsFound: Record<string, number>;
  crateFound: CrateType | null;
  petExpGained: number;
  petOldLevel: number;
  petNewLevel: number;
  currentMoney: bigint;
}

export interface HealResult {
  potionsUsed: number;
  hpBefore: number;
  hpAfter: number;
  potionsLeft: number;
}

export interface AdventureResult {
  zone: string;
  moneyGained: bigint;
  xpGained: number;
  hpLost: number;
  hpAfter: number;
  itemsFound: Record<string, number>;
  crateFound: CrateType | null;
  currentMoney: bigint;
  vampiricHealed?: number;
  enchantNote?: string | null;
}

export interface GatherResult {
  action: "nebang" | "berkebon";
  moneyGained: bigint;
  xpGained: number;
  itemsGained: Record<string, number>;
  toolBonusPercent: number;
  toolLabel?: string;
  toolLevel?: number;
  currentMoney: bigint;
  enchantNote?: string | null;
}

export interface CookResult {
  recipeId: string;
  recipeLabel: string;
  quantity: number;
  xpGained: number;
  totalOwned: number;
  sellValueEach: bigint;
}

export interface AlchemyCraftResult {
  recipeId: AlchemyItemId;
  recipeLabel: string;
  quantity: number;
  xpGained: number;
  totalOwned: number;
  effectDesc: string;
  ingredientsUsed: Record<string, number>;
}

export interface AlchemyUseResult {
  itemId: AlchemyItemId;
  itemLabel: string;
  quantityUsed: number;
  remainingOwned: number;
  summaryText: string;
  hpAfter?: number;
  clearedUgd?: boolean;
  petLabel?: string;
  petOldLevel?: number;
  petNewLevel?: number;
  petExpGained?: number;
  resetActionLabel?: string;
}

export interface ShopTradeResult {
  mode: "buy" | "sell";
  itemId: string;
  itemLabel: string;
  quantity: number;
  totalMoney: bigint;
  currentMoney: bigint;
  remainingQty: number;
}

export interface ShopBuyBatchRequest {
  itemId: string;
  quantity: number;
}

export interface ShopBuyBatchResult {
  items: {
    itemId: string;
    itemLabel: string;
    quantity: number;
    subtotalMoney: bigint;
    remainingQty: number;
  }[];
  totalMoney: bigint;
  currentMoney: bigint;
}

export type ShopSellAllScope = "food" | "material" | "all";

export interface ShopSellAllResult {
  scope: ShopSellAllScope;
  itemsSold: {
    itemId: string;
    itemLabel: string;
    quantity: number;
    subtotalMoney: bigint;
  }[];
  totalQuantity: number;
  totalMoney: bigint;
  currentMoney: bigint;
}

export interface ToolForgeResult {
  mode: "craft" | "upgrade";
  toolId: ToolType;
  toolLabel: string;
  newLevel: number;
  durability: number;
  moneySpent: bigint;
  currentMoney: bigint;
}

export interface ToolCraftBatchResult {
  crafted: {
    toolId: ToolType;
    toolLabel: string;
    newLevel: number;
    moneySpent: bigint;
  }[];
  totalMoneySpent: bigint;
  materialsUsed: Record<string, number>;
  xpGained: number;
  currentMoney: bigint;
}

export interface ToolUpgradeBatchResult {
  toolId: ToolType;
  toolLabel: string;
  oldLevel: number;
  newLevel: number;
  levelsGained: number;
  durability: number;
  totalMoneySpent: bigint;
  materialsUsed: Record<string, number>;
  xpGained: number;
  stoppedReason: "reached_target" | "max_level" | "insufficient_resources";
  currentMoney: bigint;
}

export interface EnchantOverviewEntry {
  id: ToolType;
  label: string;
  level: number;
  durability: number;
  eligible: boolean;
  currentEnchantTag: string | null;
  currentEnchantEffect: string | null;
  availableEnchants: {
    id: ToolEnchantId;
    name: string;
    rareEffect: string;
    epicEffect: string;
    mythicEffect: string;
  }[];
}

export interface EnchantOverviewResult {
  minToolLevel: number;
  costMoney: bigint;
  materials: Record<string, number>;
  forgeStoneCount: number;
  moneyBalance: bigint;
  items: Record<string, number>;
  tools: EnchantOverviewEntry[];
}

export interface EnchantToolResult {
  toolId: ToolType;
  toolLabel: string;
  toolLevel: number;
  enchantId: ToolEnchantId;
  enchantName: string;
  tier: ToolEnchantTier;
  tierLabel: string;
  tag: string;
  effect: string;
  previousEnchantTag: string | null;
  usedForgeStone: boolean;
  moneySpent: bigint;
  materialsSpent: Record<string, number>;
  xpGained: number;
  currentMoney: bigint;
}

export interface OpenCrateResult {
  crate: CrateType;
  crateLabel: string;
  openedCount: number;
  moneyGained: bigint;
  xpGained: number;
  itemsGained: Record<string, number>;
  petsGained: { pet: PetType; petLabel: string; newLevel: number; unlocked: boolean }[];
  currentMoney: bigint;
}

export interface PetCareResult {
  mode: "feed" | "ramuan";
  pet: PetType;
  petLabel: string;
  stage: PetEvolutionStage;
  oldLevel: number;
  newLevel: number;
  exp: number;
  expGained: number;
  neededExp: number;
  hunger: number;
  usedCount: number;
  requestedCount: number;
  stoppedAtMax: boolean;
  remainingSupply: number;
  readyEvoName: string | null;
}

export interface ToolRepairEntry {
  toolId: ToolType;
  toolLabel: string;
  level: number;
  durabilityBefore: number;
  durabilityAfter: number;
  moneyCost: bigint;
  materialsUsed: Record<string, number>;
}

export interface ToolRepairResult {
  repaired: ToolRepairEntry[];
  totalMoneyCost: bigint;
  totalMaterialsUsed: Record<string, number>;
  currentMoney: bigint;
}

export interface BossFightResult {
  bossId: BossFightId;
  bossName: string;
  tierLabel?: string;
  evolved: boolean;
  evolvedFrom: string | null;
  autoWon: boolean;
  won: boolean;
  playerPower: number;
  bossPower: number;
  hpLost: number;
  hpAfter: number;
  moneyGained: bigint;
  xpGained: number;
  crateGained: CrateType | null;
  materialsGained?: Record<string, number>;
  petDropped: boolean;
  petNewLevel: number;
  petDisplayName: string;
  perkNote: string | null;
  currentMoney: bigint;
  swordDurabilityAfter: number;
  armorDurabilityAfter: number;
  vampiricHealed?: number;
  enchantNote?: string | null;
}

export interface SoloBossOverviewEntry {
  id: BossFightId;
  command: string;
  bossName: string;
  tierLabel: string;
  powerRange: string;
  minGearLevel: number | null;
  cooldownLabel: string;
  remainingMs: number;
  eligible: boolean;
}

export interface SoloBossOverviewResult {
  playerPower: number;
  swordLevel: number;
  armorLevel: number;
  bosses: SoloBossOverviewEntry[];
}

interface InfiniteProfileStore {
  findOrCreate(groupJid: string, userJid: string, tx?: unknown): Promise<GroupMemberProfile>;
}

interface InfiniteTxStore {
  create(
    data: {
      profileId: string;
      groupJid: string;
      userJid: string;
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

interface InfiniteTx {
  groupMemberProfile: {
    update(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }): Promise<GroupMemberProfile>;
    updateMany(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }): Promise<{ count: number }>;
    findUniqueOrThrow(args: { where: Record<string, unknown> }): Promise<GroupMemberProfile>;
  };
}

interface InfiniteDb {
  $transaction<T>(fn: (tx: InfiniteTx) => Promise<T>): Promise<T>;
}

export function calculatePlayerCombatPower(
  level: number,
  state: MemberRpgState,
  matchingPet?: PetType,
  nowMs: number = Date.now(),
): number {
  const safeLevel = Math.max(1, Math.floor(level));
  const base = Math.min(35, safeLevel) * 4 + Math.max(0, safeLevel - 35) * 2;
  const swordLv =
    state.tools.sword.level > 0 && state.tools.sword.durability > 0 ? state.tools.sword.level : 0;
  const swordBonus =
    Math.min(10, swordLv) * 18 +
    Math.max(0, Math.min(10, swordLv - 10)) * 15 +
    Math.max(0, swordLv - 20) * 12;
  const armorLv =
    state.tools.armor.level > 0 && state.tools.armor.durability > 0 ? state.tools.armor.level : 0;
  const armorBonus =
    Math.min(10, armorLv) * 12 +
    Math.max(0, Math.min(10, armorLv - 10)) * 10 +
    Math.max(0, armorLv - 20) * 8;

  let bestPetPower = 0;
  for (const petKey of PET_TYPES) {
    const pet = state.pets[petKey];
    if (pet.level > 0) {
      const stage = clampPetStage(pet.stage);
      const weight = matchingPet === petKey ? 16 : 10;
      const scaledLv = Math.min(20, pet.level) + Math.max(0, pet.level - 20) * 0.6;
      const pwr = Math.round(scaledLv * weight * getPetPowerMultiplier(stage));
      if (pwr > bestPetPower) bestPetPower = pwr;
    }
  }

  const featured = getFeaturedPet(state);
  const centaurVanguardBonus =
    featured?.id === "centaur" && featured.stage > 0
      ? PET_CENTAUR_VANGUARD_POWER[featured.stage]
      : 0;
  const nagaPowerMult =
    featured?.id === "naga" && featured.stage > 0
      ? PET_NAGA_POWER_MULT[featured.stage]
      : 1;

  const rawPower = base + swordBonus + armorBonus + bestPetPower + centaurVanguardBonus;
  const strMult = 1 + state.skills.str * 0.015;
  const buffMult = state.buffs.jamukuat > nowMs ? 1.25 : 1;
  const resonance = resolveSetResonance(state);
  const teamSynergy = computeTeamPetSynergy(state);
  const progressionPctMult = 1 + (resonance.powerBonusPct + teamSynergy.powerBonusPct) / 100;
  return Math.round(rawPower * strMult * buffMult * nagaPowerMult * progressionPctMult);
}

export function calculateToolRepairQuote(
  toolId: ToolType,
  level: number,
  durability: number,
  state?: MemberRpgState,
): { moneyCost: bigint; materials: Record<string, number> } {
  const quote = computeToolRepairQuote(toolId, level, durability, state);
  return { moneyCost: quote.moneyCost, materials: quote.materials };
}

export class RpgInfiniteService {
  constructor(
    private readonly profileRepo: InfiniteProfileStore = new GroupMemberProfileRepository(),
    private readonly txRepo: InfiniteTxStore = new GroupMemberTransactionRepository(),
    private readonly random: RandomProvider = defaultRandom,
    private readonly db: InfiniteDb = prisma,
  ) {}

  async getInventory(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<InventorySnapshot> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);

    const tools = TOOL_TYPES.map((id) => {
      const tool = state.tools[id];
      const spec = tool.enchant ? findToolEnchantSpec(id, tool.enchant.id) : null;
      return {
        id,
        label: TOOL_SPECS[id].label,
        level: tool.level,
        durability: tool.durability,
        enchantTag: formatToolEnchantTag(id, tool.enchant),
        enchantEffect: spec && tool.enchant ? spec.effectByTier[tool.enchant.tier] : null,
      };
    });

    const crates = CRATE_TYPES.map((id) => ({
      id,
      count: state.crates[id],
    }));

    const items: InventorySnapshot["items"] = [];
    for (const [id, count] of Object.entries(state.items)) {
      if (count > 0) {
        const spec = SHOP_ITEM_MAP.get(id);
        items.push({
          id,
          label: spec?.label ?? id,
          count,
          sellPrice: spec?.sellPrice ?? 100_000n,
        });
      }
    }
    items.sort((a, b) => a.label.localeCompare(b.label));

    return {
      hp: state.hp,
      maxHp: MAX_PLAYER_HP,
      level: Math.max(1, profile.level),
      moneyBalance: profile.moneyBalance,
      bankBalance: profile.bankBalance,
      ugdRemainingMs: getRemainingUgdMs(state, now.getTime()),
      tools,
      crates,
      items,
    };
  }

  async getPetPen(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<PetPenSnapshot> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);
    const nowMs = now.getTime();

    const pets = PET_TYPES.map((id) => {
      const p = state.pets[id];
      const stage = clampPetStage(p.stage);
      const nextEvo = getNextPetEvolutionSpec(id, stage);
      const perkSpec = PET_SPECIES_PERKS[id];
      return {
        id,
        label: getPetDisplayName(id, stage),
        baseLabel: PET_LABELS[id],
        level: p.level,
        stage,
        exp: p.exp,
        neededExp: p.level >= MAX_PET_LEVEL ? 0 : getPetExpToNextLevel(p.level),
        hunger: p.hunger,
        power: calculateFeaturedPetPower(p.level, stage),
        perkTitle: perkSpec.title,
        perkSummary: perkSpec.perkSummaryByStage[stage],
        nextEvoName: nextEvo?.name ?? null,
        nextEvoMinLevel: nextEvo?.minPetLevel ?? null,
        readyToEvolve: nextEvo !== null && p.level >= nextEvo.minPetLevel,
      };
    });

    let expedition: PetPenSnapshot["expedition"] = null;
    if (state.petExpedition) {
      const exp = state.petExpedition;
      const zone = PET_EXPEDITION_ZONE_MAP.get(exp.zoneId);
      const remainingMs = Math.max(0, exp.endsAt - nowMs);
      expedition = {
        pet: exp.pet,
        petLabel: getPetDisplayName(exp.pet, state.pets[exp.pet].stage),
        zoneName: zone?.name ?? "Zona Petualangan",
        remainingMs,
        ready: remainingMs <= 0,
      };
    }

    return {
      pets,
      foodCount: state.items.makananpet ?? 0,
      elixirCount: state.items.ramuanpet ?? 0,
      corruptionSynergy: resolveCorruptionPetSynergy(state),
      expedition,
    };
  }

  async adoptPet(groupJid: string, userJid: string, pet: PetType): Promise<PetAdoptResult> {
    const spec = PET_SHOP_MAP.get(pet);
    if (!spec) {
      throw new AppUserError(
        `Pet *${PET_LABELS[pet]}* tidak dijual langsung di Pet Shop! Dapatkan lewat *.telurpet mitos*, *.open*, atau *.fight${pet}*.`,
      );
    }

    const xpGained = applyGroupXpEvent(groupJid, 50);
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const playerLevel = Math.max(1, profile.level);

      if (playerLevel < spec.minLevel) {
        throw new AppUserError(
          `Syarat adopsi *${spec.label}* minimal Level ${String(spec.minLevel)} (levelmu saat ini Lv.${String(playerLevel)}).`,
        );
      }
      if (state.pets[pet].level > 0) {
        throw new AppUserError(
          `Kamu sudah memiliki pet *${PET_LABELS[pet]}* (Lv.${String(state.pets[pet].level)})! Naikkan levelnya lewat *.feed ${pet}*, *.ramuan ${pet}*, atau *.telurpet*.`,
        );
      }
      if (profile.moneyBalance < spec.price) {
        throw new AppUserError(
          `Biaya adopsi *${spec.label}* sebesar ${formatRupiah(spec.price)}, dompetmu baru ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const nextState = withPetState(state, pet, { level: 1, exp: 0, hunger: 100 });
      const debitRes = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: spec.price } },
        data: {
          moneyBalance: { decrement: spec.price },
          experience: { increment: xpGained },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (debitRes.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup saat memproses adopsi pet.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -spec.price,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `petshop_adopt_${pet}`,
        },
        tx,
      );

      return {
        pet,
        petLabel: PET_LABELS[pet],
        pricePaid: spec.price,
        xpGained,
        currentMoney: updated.moneyBalance,
      };
    });
  }

  async hatchPetEgg(
    groupJid: string,
    userJid: string,
    tier: PetEggTier,
  ): Promise<PetEggHatchResult> {
    const spec = PET_EGG_MAP.get(tier);
    if (!spec) {
      throw new AppUserError("Tier telur tersedia: biasa, langka, mitos.");
    }

    const totalWeight = spec.pool.reduce((sum, entry) => sum + entry.weight, 0);
    const roll = this.random.intBetween(1, Math.max(1, totalWeight));
    let cursor = 0;
    let hatchedPet: PetType = spec.pool[0]?.pet ?? "kucing";
    for (const entry of spec.pool) {
      cursor += entry.weight;
      if (roll <= cursor) {
        hatchedPet = entry.pet;
        break;
      }
    }

    const xpGained = applyGroupXpEvent(groupJid, spec.xp);
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const playerLevel = Math.max(1, profile.level);

      if (playerLevel < spec.minLevel) {
        throw new AppUserError(
          `Syarat menetas *${spec.label}* minimal Level ${String(spec.minLevel)} (levelmu saat ini Lv.${String(playerLevel)}).`,
        );
      }
      if (profile.moneyBalance < spec.price) {
        throw new AppUserError(
          `Harga *${spec.label}* adalah ${formatRupiah(spec.price)}, dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const cur = state.pets[hatchedPet];
      const oldLevel = cur.level;
      let newLevel = oldLevel;
      let outcome: PetEggHatchResult["outcome"] = "unlocked";
      const bonusItems: Record<string, number> = {};
      let nextState = state;

      if (oldLevel <= 0) {
        newLevel = 1;
        outcome = "unlocked";
        nextState = withPetState(state, hatchedPet, { level: 1, exp: 0, hunger: 100 });
      } else if (oldLevel < MAX_PET_LEVEL) {
        newLevel = oldLevel + 1;
        outcome = "leveled_up";
        nextState = withPetState(state, hatchedPet, {
          level: newLevel,
          exp: cur.exp,
          hunger: 100,
        });
      } else {
        outcome = "max_compensated";
        bonusItems.ramuanpet = 3;
        bonusItems.makananpet = 5;
        nextState = withItemsDelta(state, bonusItems);
      }

      const debitRes = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: spec.price } },
        data: {
          moneyBalance: { decrement: spec.price },
          experience: { increment: xpGained },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (debitRes.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup membeli telur pet.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -spec.price,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `telurpet_${tier}_${hatchedPet}`,
        },
        tx,
      );

      return {
        tier,
        eggLabel: spec.label,
        pricePaid: spec.price,
        pet: hatchedPet,
        petLabel: getPetDisplayName(hatchedPet, nextState.pets[hatchedPet].stage),
        outcome,
        oldLevel,
        newLevel,
        bonusItems,
        xpGained,
        currentMoney: updated.moneyBalance,
      };
    });
  }

  async getPetExpeditionStatus(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<PetExpeditionStatus> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);
    const nowMs = now.getTime();

    const ownedPets = PET_TYPES.filter((id) => state.pets[id].level > 0).map((id) => ({
      id,
      label: getPetDisplayName(id, state.pets[id].stage),
      level: state.pets[id].level,
      hunger: state.pets[id].hunger,
    }));

    if (!state.petExpedition) {
      return { active: null, ownedPets };
    }

    const exp = state.petExpedition;
    const zone = PET_EXPEDITION_ZONE_MAP.get(exp.zoneId);
    const remainingMs = Math.max(0, exp.endsAt - nowMs);

    return {
      active: {
        pet: exp.pet,
        petLabel: getPetDisplayName(exp.pet, state.pets[exp.pet].stage),
        petLevel: state.pets[exp.pet].level,
        zoneName: zone?.name ?? "Zona Petualangan",
        remainingMs,
        ready: remainingMs <= 0,
      },
      ownedPets,
    };
  }

  async startPetExpedition(
    groupJid: string,
    userJid: string,
    requestedPet?: PetType,
    now: Date = new Date(),
  ): Promise<PetExpeditionStartResult> {
    const nowMs = now.getTime();
    const zone = PET_EXPEDITION_ZONES[this.random.intBetween(0, PET_EXPEDITION_ZONES.length - 1)] ?? {
      id: "lembah_bambu",
      name: "Lembah Bambu Berkabut",
      desc: "Kaya kayu, batu & pakan alami",
    };

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);

      if (state.petExpedition) {
        const rem = Math.max(0, state.petExpedition.endsAt - nowMs);
        const expPetLabel = getPetDisplayName(
          state.petExpedition.pet,
          state.pets[state.petExpedition.pet].stage,
        );
        if (rem <= 0) {
          throw new AppUserError(
            `Ekspedisi *${expPetLabel}* sudah selesai! Ketik *.ekspedisipet klaim* dulu untuk ambil hadiahnya.`,
          );
        }
        throw new AppUserError(
          `Pet *${expPetLabel}* masih dalam ekspedisi (sisa *${formatRemainingDuration(rem)}*).`,
        );
      }

      const chosenPet: PetType | null = requestedPet ?? getFeaturedPet(state)?.id ?? null;
      if (!chosenPet || state.pets[chosenPet].level <= 0) {
        throw new AppUserError(
          requestedPet
            ? `Kamu belum memiliki pet *${PET_LABELS[requestedPet]}*. Dapatkan lewat *.petshop* atau *.telurpet*!`
            : "Kamu belum memiliki pet di kandang! Adopsi dulu di *.petshop* atau *.telurpet*.",
        );
      }

      const petState = state.pets[chosenPet];
      const petStage = clampPetStage(petState.stage);
      const petLabel = getPetDisplayName(chosenPet, petStage);
      const centaurDiscount =
        chosenPet === "centaur" ? PET_CENTAUR_HUNGER_DISCOUNT[petStage] : 0;
      const hungerCost = Math.max(5, PET_EXPEDITION_HUNGER_COST - centaurDiscount);
      if (petState.hunger < hungerCost) {
        throw new AppUserError(
          `Pet *${petLabel}* terlalu lapar (${String(petState.hunger)}%). Beri makan dulu lewat *.feed ${chosenPet}*!`,
        );
      }

      const hungerAfter = Math.max(0, petState.hunger - hungerCost);
      let nextState = withPetState(state, chosenPet, {
        ...petState,
        hunger: hungerAfter,
      });
      nextState = withPetExpedition(nextState, {
        pet: chosenPet,
        zoneId: zone.id,
        startedAt: nowMs,
        endsAt: nowMs + PET_EXPEDITION_DURATION_MS,
      });

      await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: { rpgState: serializeRpgState(nextState) },
      });

      return {
        pet: chosenPet,
        petLabel,
        petLevel: petState.level,
        zoneName: zone.name,
        durationMs: PET_EXPEDITION_DURATION_MS,
        hungerAfter,
      };
    });
  }

  async claimPetExpedition(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<PetExpeditionClaimResult> {
    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);

      if (!state.petExpedition) {
        throw new AppUserError(
          "Tidak ada pet yang sedang menjalankan ekspedisi. Kirim pet dulu dengan *.ekspedisipet <pet>*!",
        );
      }

      const exp = state.petExpedition;
      const petState = state.pets[exp.pet];
      const petStage = clampPetStage(petState.stage);
      const petLabel = getPetDisplayName(exp.pet, petStage);
      const remainingMs = Math.max(0, exp.endsAt - nowMs);
      if (remainingMs > 0) {
        throw new AppUserError(
          `Pet *${petLabel}* masih menjelajah! Kembali dalam *${formatRemainingDuration(remainingMs)}*.`,
        );
      }

      const tier = PET_TIER_WEIGHT[exp.pet];
      const petOldLevel = Math.max(1, petState.level);
      const zone = PET_EXPEDITION_ZONE_MAP.get(exp.zoneId);

      // Loot skala tier, level, & perk evolusi pet
      const griffinSupplyBonus =
        exp.pet === "griffin" ? PET_GRIFFIN_EXP_SUPPLY_BONUS[petStage] : 0;
      const nagaMineralBonus = exp.pet === "naga" ? PET_NAGA_MINERAL_BONUS[petStage] : 0;

      const itemsFound: Record<string, number> = {
        makananpet:
          this.random.intBetween(1, 2 + (tier >= 4 ? 1 : 0)) + (griffinSupplyBonus >= 2 ? 1 : 0),
        kayu: this.random.intBetween(2, 4 + tier),
        batu: this.random.intBetween(2, 4 + tier),
        besi: this.random.intBetween(1, 2 + Math.floor(tier / 2)) + nagaMineralBonus,
      };
      if (this.random.chance(Math.min(0.85, 0.25 + tier * 0.08 + petStage * 0.05))) {
        itemsFound.emas =
          this.random.intBetween(1, 1 + Math.floor(tier / 3)) + Math.floor(nagaMineralBonus / 2);
      }
      if (
        (tier >= 4 || nagaMineralBonus >= 2) &&
        this.random.chance(Math.min(0.75, 0.25 + Math.max(0, tier - 4) * 0.1 + petStage * 0.06))
      ) {
        itemsFound.berlian = 1 + (nagaMineralBonus >= 5 ? 2 : nagaMineralBonus >= 3 ? 1 : 0);
      }
      const ramuanChance = Math.min(
        0.75,
        0.12 + tier * 0.04 + petOldLevel * 0.008 + griffinSupplyBonus * 0.08,
      );
      if (this.random.chance(ramuanChance)) {
        itemsFound.ramuanpet = 1 + (griffinSupplyBonus >= 4 ? 2 : griffinSupplyBonus >= 2 ? 1 : 0);
      }

      // Stage 3-5 Alkemis Drops: ekspedisi tingkat lanjut membawa bahan tempa & kapsul
      if (petStage >= 3 && this.random.chance(petStage >= 5 ? 0.48 : petStage === 4 ? 0.35 : 0.22)) {
        const dropKey = this.random.chance(0.55) ? "kapsulpet" : "elixir";
        itemsFound[dropKey] = (itemsFound[dropKey] ?? 0) + 1;
      }
      if (petStage >= 4 && this.random.chance(petStage >= 5 ? 0.28 : 0.14)) {
        itemsFound.batutempa = (itemsFound.batutempa ?? 0) + 1;
      }
      if (petStage >= 5 && this.random.chance(0.15)) {
        itemsFound.jampasir = (itemsFound.jampasir ?? 0) + 1;
      }

      let crateFound: CrateType | null = null;
      const kucingCrateBonus = exp.pet === "kucing" ? PET_KUCING_CRATE_BONUS[petStage] : 0;
      const crateRollChance = Math.min(
        0.85,
        0.14 + tier * 0.04 + petOldLevel * 0.008 + petStage * 0.03 + kucingCrateBonus,
      );
      if (this.random.chance(crateRollChance)) {
        if ((tier >= 5 || petStage >= 3) && this.random.chance(Math.min(0.55, 0.22 + petStage * 0.05))) {
          crateFound = "mythic";
        } else if ((tier >= 3 || petStage >= 2) && this.random.chance(0.45)) {
          crateFound = "uncommon";
        } else {
          crateFound = "common";
        }
      }

      const basePocket = BigInt(this.random.intBetween(350_000, 700_000));
      const kyubiMoneyBonusPct = exp.pet === "kyubi" ? PET_KYUBI_EXP_MONEY_PCT[petStage] : 0;
      const berkahPetActive = isFlashWeatherActive(groupJid, "berkah_pet", nowMs);
      const petWeatherMultPct = berkahPetActive ? 30 : 0;
      const petFactorPct = BigInt(
        100 + tier * 15 + petOldLevel * 3 + petStage * 12 + kyubiMoneyBonusPct + petWeatherMultPct,
      );
      const scaledMoney = (basePocket * petFactorPct) / 100n;
      const moneyGained = clampMoneyCredit(profile.moneyBalance, scaledMoney);

      const phonixXpBoostPct = exp.pet === "phonix" ? PET_PHONIX_EXP_XP_PCT[petStage] : 0;
      const basePlayerXp = Math.round(((75 + tier * 15 + petStage * 20) * (100 + phonixXpBoostPct)) / 100);
      const xpGained = applyGroupXpEvent(groupJid, basePlayerXp, nowMs);

      const rawPetExp = ((65 + tier * 12 + petOldLevel * 6 + petStage * 30) * (100 + phonixXpBoostPct)) / 100;
      const petExpGained = Math.round(rawPetExp * (berkahPetActive ? 1.3 : 1));
      const leveled = applyPetExpGain(petOldLevel, petState.exp, petExpGained, MAX_PET_LEVEL);
      const nextPetLevel = leveled.level;
      const nextPetExp = leveled.exp;

      let nextState = withPetExpedition(state, null);
      nextState = withPetState(nextState, exp.pet, {
        level: nextPetLevel,
        exp: nextPetExp,
        hunger: petState.hunger,
        stage: petStage,
      });
      nextState = withItemsDelta(nextState, itemsFound);
      if (crateFound) {
        nextState = withCrateDelta(nextState, crateFound, 1);
      }

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          moneyBalance: { increment: moneyGained },
          totalMoneyEarned: { increment: moneyGained },
          experience: { increment: xpGained },
          rpgState: serializeRpgState(nextState),
        },
      });

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_EARN,
          amount: moneyGained,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `pet_expedition_${exp.pet}`,
        },
        tx,
      );

      return {
        pet: exp.pet,
        petLabel,
        zoneName: zone?.name ?? "Zona Petualangan",
        moneyGained,
        xpGained,
        itemsFound,
        crateFound,
        petExpGained,
        petOldLevel,
        petNewLevel: nextPetLevel,
        currentMoney: updated.moneyBalance,
      };
    });
  }

  async healPlayer(groupJid: string, userJid: string, requestedCount?: number): Promise<HealResult> {
    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);

      if (state.hp >= MAX_PLAYER_HP) {
        throw new AppUserError("HP kamu sudah penuh (100/100)! Tidak perlu pakai potion.");
      }

      const ownedPotions = state.items.potion ?? 0;
      if (ownedPotions <= 0) {
        throw new AppUserError(
          "Kamu belum punya Potion HP! Beli dulu di toko: *.shop buy potion 3*",
        );
      }

      const missingHp = MAX_PLAYER_HP - state.hp;
      const neededToFull = Math.ceil(missingHp / POTION_HEAL_AMOUNT);
      const countToUse =
        requestedCount !== undefined
          ? Math.max(1, Math.min(requestedCount, ownedPotions, neededToFull))
          : Math.min(ownedPotions, neededToFull);

      const hpAfter = Math.min(MAX_PLAYER_HP, state.hp + countToUse * POTION_HEAL_AMOUNT);
      const nextState = withItemDelta(withHp(state, hpAfter), "potion", -countToUse);

      await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: { rpgState: serializeRpgState(nextState) },
      });

      return {
        potionsUsed: countToUse,
        hpBefore: state.hp,
        hpAfter,
        potionsLeft: nextState.items.potion ?? 0,
      };
    });
  }

  async runAdventure(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<AdventureResult> {
    const cooldownMs = INFINITE_RPG_COOLDOWNS_MS.adventure ?? 60 * 60 * 1000;
    const nowMs = now.getTime();
    const zone =
      ADVENTURE_ZONES[this.random.intBetween(0, ADVENTURE_ZONES.length - 1)] ?? ADVENTURE_ZONES[0];
    const baseMoney = BigInt(this.random.intBetween(450_000, 1_200_000));
    const xpGained = applyGroupXpEvent(groupJid, this.random.intBetween(90, 180), nowMs);
    const rawDamage = this.random.intBetween(18, 34);
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);

      const jailRem = getRemainingJailMs(state, nowMs);
      if (jailRem > 0) {
        throw new AppUserError(
          `Kamu sedang ditahan di penjara (*${formatRemainingDuration(jailRem)}* lagi)! Tidak bisa berpetualang sebelum bebas atau ketik *.tebuspenjara*.`,
        );
      }

      const ugdRem = getRemainingUgdMs(state, nowMs);
      if (ugdRem > 0) {
        throw new AppUserError(
          `Kamu sedang dirawat di UGD! Istirahat dulu *${formatRemainingDuration(ugdRem)}* lagi.`,
        );
      }

      if (state.hp < MIN_HP_FOR_COMBAT) {
        throw new AppUserError(
          `HP kamu terlalu rendah (${String(state.hp)}/100)! Pulihkan dulu dengan *.heal* sebelum berpetualang.`,
        );
      }

      const cdRem = getRemainingCooldownMs(state, "adventure", cooldownMs, nowMs);
      if (cdRem > 0) {
        throw new AppUserError(
          `Kamu baru pulang berpetualang. Tunggu *${formatRemainingDuration(cdRem)}* lagi.`,
        );
      }

      const featured = getFeaturedPet(state);
      const griffinMitPct =
        featured?.id === "griffin" && featured.stage > 0
          ? PET_GRIFFIN_BOSS_MIT_PCT[featured.stage]
          : 0;
      const phonixMitPct =
        featured?.id === "phonix" && featured.stage > 0
          ? PET_PHONIX_BOSS_MIT_PCT[featured.stage]
          : 0;
      const petMitFactor = Math.max(0.55, 1 - (griffinMitPct + phonixMitPct) / 100);
      const hpLost = computeBossHpDamage(rawDamage, state, 12, petMitFactor);
      const rawHpAfter = Math.max(0, state.hp - hpLost);
      const fatalGuard = resolveFatalHpSurvival(rawHpAfter, true, state, (c) =>
        this.random.chance(c),
      );

      const effectiveSwordLevel =
        state.tools.sword.durability > 0 ? state.tools.sword.level : 0;
      const swordEnchant = effectiveSwordLevel > 0 ? state.tools.sword.enchant : null;
      const vampiricHealed =
        fatalGuard.hpAfter > 0 && swordEnchant?.id === "vampiric"
          ? ENCHANT_VAMPIRIC_HEAL[swordEnchant.tier]
          : 0;
      const hpAfter =
        vampiricHealed > 0
          ? Math.min(MAX_PLAYER_HP, fatalGuard.hpAfter + vampiricHealed)
          : fatalGuard.hpAfter;

      const executionerChance =
        swordEnchant?.id === "executioner" ? ENCHANT_EXECUTIONER_CRIT[swordEnchant.tier] : 0;
      const executionerCrit = executionerChance > 0 && this.random.chance(executionerChance);
      const finalXpGained = applyPrestigeXpBoost(
        applyPhonixActiveXpBonus(
          executionerCrit ? Math.round(xpGained * 1.2) : xpGained,
          state,
        ),
        state.prestige,
      );

      const swordBonusPct =
        Math.min(10, effectiveSwordLevel) * 8 +
        Math.max(0, Math.min(10, effectiveSwordLevel - 10)) * 3 +
        Math.max(0, effectiveSwordLevel - 20) * 2;
      const kyubiAdvBonusPct =
        featured?.id === "kyubi" && featured.stage > 0
          ? PET_KYUBI_ACTIVE_MONEY_PCT[featured.stage]
          : 0;
      const execMoneyPct = executionerCrit ? ENCHANT_EXECUTIONER_MONEY_PCT : 0;
      const boostedBase =
        (baseMoney * BigInt(100 + swordBonusPct + kyubiAdvBonusPct + execMoneyPct)) / 100n;
      const moneyGained = clampMoneyCredit(
        profile.moneyBalance,
        applyPrestigeMoneyBoost(scaleMoneyByLevel(boostedBase, profile.level), state.prestige),
      );

      const dropMult = executionerCrit ? 2 : 1;
      const itemsFound: Record<string, number> = {
        kayu: this.random.intBetween(1, 3),
        batu: this.random.intBetween(1, 3),
        besi: this.random.intBetween(1, 2),
      };
      if (this.random.chance(Math.min(0.85, 0.4 * dropMult))) {
        itemsFound.emas = this.random.intBetween(1, 2);
      }
      if (this.random.chance(Math.min(0.4, 0.15 * dropMult))) {
        itemsFound.berlian = 1;
      }
      if (this.random.chance(0.55)) {
        itemsFound.daging = this.random.intBetween(1, 3);
      }

      const kucingCrateBonus =
        featured?.id === "kucing" && featured.stage > 0
          ? PET_KUCING_CRATE_BONUS[featured.stage]
          : 0;
      let crateFound: CrateType | null = null;
      if (this.random.chance(Math.min(0.25, (0.05 + kucingCrateBonus * 0.25) * dropMult))) {
        crateFound = "mythic";
      } else if (this.random.chance(Math.min(0.45, (0.2 + kucingCrateBonus * 0.5) * dropMult))) {
        crateFound = "uncommon";
      } else if (this.random.chance(Math.min(0.8, (0.45 + kucingCrateBonus) * dropMult))) {
        crateFound = "common";
      }

      const maxCombatLv = Math.max(
        effectiveSwordLevel,
        state.tools.armor.durability > 0 ? state.tools.armor.level : 0,
      );
      const wearDelta = computeGearDurabilityWear(
        maxCombatLv,
        3,
        featured,
        this.random.chance(0.35),
      );
      let nextState = withUpdatedCooldown(withHp(state, hpAfter), "adventure", nowMs);
      nextState = withToolsDurabilityDelta(nextState, { sword: wearDelta, armor: wearDelta });
      nextState = withItemsDelta(nextState, itemsFound);
      if (crateFound) {
        nextState = withCrateDelta(nextState, crateFound, 1);
      }

      const enchantNotes: string[] = [];
      if (fatalGuard.survivalNote) {
        enchantNotes.push(fatalGuard.survivalNote);
      }
      if (vampiricHealed > 0) {
        enchantNotes.push(`🩸 Vampiric (+${String(vampiricHealed)} HP)`);
      }
      if (executionerCrit) {
        enchantNotes.push("⚡ Executioner Crit (+25% Cuan, +20% XP, 2x Drop)");
      }

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          moneyBalance: { increment: moneyGained },
          totalMoneyEarned: { increment: moneyGained },
          experience: { increment: finalXpGained },
          rpgState: serializeRpgState(nextState),
        },
      });

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_EARN,
          amount: moneyGained,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: "adventure",
        },
        tx,
      );

      return {
        zone,
        moneyGained,
        xpGained: finalXpGained,
        hpLost,
        hpAfter,
        itemsFound,
        crateFound,
        currentMoney: updated.moneyBalance,
        vampiricHealed,
        enchantNote: enchantNotes.length > 0 ? enchantNotes.join(" | ") : null,
      };
    });
  }

  async runGathering(
    groupJid: string,
    userJid: string,
    action: "nebang" | "berkebon",
    now: Date = new Date(),
  ): Promise<GatherResult> {
    const cooldownMs = INFINITE_RPG_COOLDOWNS_MS[action] ?? 60 * 60 * 1000;
    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const jailRem = getRemainingJailMs(state, nowMs);
      if (jailRem > 0) {
        throw new AppUserError(
          `Kamu sedang ditahan di penjara (*${formatRemainingDuration(jailRem)}* lagi)! Tidak bisa .${action} sebelum bebas atau ketik *.tebuspenjara*.`,
        );
      }
      const cdRem = getRemainingCooldownMs(state, action, cooldownMs, nowMs);
      if (cdRem > 0) {
        throw new AppUserError(
          `Tunggu *${formatRemainingDuration(cdRem)}* lagi sebelum .${action} kembali.`,
        );
      }

      const toolKey: ToolType = action === "nebang" ? "pickaxe" : "fishingrod";
      const toolState = state.tools[toolKey];
      const toolLevel = toolState.durability > 0 ? toolState.level : 0;
      const toolEnchant = toolLevel > 0 ? toolState.enchant : null;

      const featured = getFeaturedPet(state);
      const kyubiGatherMoneyPct =
        featured?.id === "kyubi" && featured.stage > 0
          ? PET_KYUBI_ACTIVE_MONEY_PCT[featured.stage]
          : 0;
      const abundantMoneyPct =
        action === "berkebon" && toolEnchant?.id === "abundant_harvest"
          ? ENCHANT_ABUNDANT_MONEY_PCT[toolEnchant.tier]
          : 0;

      // Penyeimbang Anti-Inflasi: Lv.1-10 +15%/lv (150%), Lv.11-20 +5%/lv (200%), Lv.21-30 +3%/lv (cap +230%)
      const toolBonusPercent = computeToolGatheringMoneyBonusPct(toolLevel);
      const baseMoney = BigInt(this.random.intBetween(280_000, 680_000));
      const boosted =
        (baseMoney * BigInt(100 + toolBonusPercent + kyubiGatherMoneyPct + abundantMoneyPct)) / 100n;
      const moneyGained = clampMoneyCredit(
        profile.moneyBalance,
        applyPrestigeMoneyBoost(scaleMoneyByLevel(boosted, profile.level), state.prestige),
      );
      const xpGained = applyPrestigeXpBoost(
        applyPhonixActiveXpBonus(
          applyGroupXpEvent(groupJid, 65 + toolLevel * 5, nowMs),
          state,
        ),
        state.prestige,
      );

      const itemsGained: Record<string, number> = {};
      const enchantNotes: string[] = [];
      let crateDropped: CrateType | null = null;
      if (kyubiGatherMoneyPct > 0) {
        enchantNotes.push(`🦊 Kyubi (+${String(kyubiGatherMoneyPct)}% Cuan)`);
      }

      if (action === "nebang") {
        itemsGained.kayu = this.random.intBetween(3, 6) + Math.floor(toolLevel / 2);
        itemsGained.batu = this.random.intBetween(1, 3) + (toolLevel >= 15 ? 1 : 0);
        if (this.random.chance(Math.min(0.85, 0.35 + toolLevel * 0.025))) {
          itemsGained.besi = this.random.intBetween(1, 2 + (toolLevel >= 20 ? 1 : 0));
        }

        const nagaMineralBonus =
          featured?.id === "naga" && featured.stage > 0
            ? PET_NAGA_MINERAL_BONUS[featured.stage] * 0.025
            : 0;
        const veinBonus =
          toolEnchant?.id === "vein_seeker" ? ENCHANT_VEIN_BONUS[toolEnchant.tier] : 0;
        const emasChance = Math.min(
          0.85,
          Math.max(0, (toolLevel - 10) * 0.03) + veinBonus + nagaMineralBonus,
        );
        if (emasChance > 0 && this.random.chance(emasChance)) {
          itemsGained.emas = this.random.intBetween(1, toolLevel >= 22 ? 2 : 1);
          if (veinBonus > 0) enchantNotes.push("⛏️ Vein Seeker (Emas)");
        }
        const berlianChance = Math.min(
          0.45,
          (toolLevel >= 20 ? 0.05 + (toolLevel - 20) * 0.015 : 0) +
            veinBonus * 0.45 +
            nagaMineralBonus * 0.4,
        );
        if (berlianChance > 0 && this.random.chance(berlianChance)) {
          itemsGained.berlian = 1;
          if (veinBonus > 0) enchantNotes.push("💎 Vein Seeker (Berlian)");
        }
        if (
          toolEnchant?.id === "vein_seeker" &&
          (toolEnchant.tier === "epic" || toolEnchant.tier === "mythic") &&
          this.random.chance(toolEnchant.tier === "mythic" ? 0.06 : 0.03)
        ) {
          itemsGained.batutempa = 1;
          enchantNotes.push("🔥 Vein Seeker (Batu Tempa)");
        }
        if (toolEnchant?.id === "sturdy") {
          const doubleRollChance =
            toolEnchant.tier === "mythic" ? 0.35 : toolEnchant.tier === "epic" ? 0.22 : 0.12;
          if (this.random.chance(doubleRollChance)) {
            itemsGained.kayu *= 2;
            itemsGained.batu *= 2;
            if (itemsGained.besi) itemsGained.besi *= 2;
            enchantNotes.push("🔩 Unbreaking (2x Mineral)");
          }
        }

        if (isFlashWeatherActive(groupJid, "demam_emas", nowMs)) {
          itemsGained.kayu *= 2;
          itemsGained.batu *= 2;
          if (itemsGained.besi) itemsGained.besi *= 2;
          itemsGained.emas = (itemsGained.emas ?? 0) + 1;
          enchantNotes.push("⛏️ Cuaca Demam Emas (2x Material +1 Emas)");
        }
      } else {
        const abundantExtra =
          toolEnchant?.id === "abundant_harvest" ? ENCHANT_ABUNDANT_EXTRA[toolEnchant.tier] : 0;
        const treasureBonus =
          toolEnchant?.id === "treasure_catch" ? ENCHANT_TREASURE_BONUS[toolEnchant.tier] : 0;

        itemsGained.apel = this.random.intBetween(2, 5) + abundantExtra;
        itemsGained.mangga = this.random.intBetween(1, 4) + (abundantExtra >= 2 ? 1 : 0);
        itemsGained.pisang = this.random.intBetween(2, 4);
        itemsGained.anggur =
          this.random.intBetween(1, 3) + (toolLevel >= 15 ? 1 : 0) + (abundantExtra >= 3 ? 1 : 0);
        if (abundantExtra > 0) {
          enchantNotes.push(`🌾 Abundant Harvest (+${String(abundantMoneyPct)}% Cuan, +${String(abundantExtra)})`);
        }

        if (this.random.chance(Math.min(0.9, 0.4 + toolLevel * 0.02 + treasureBonus))) {
          itemsGained.ikan =
            this.random.intBetween(1, 3 + (toolLevel >= 20 ? 1 : 0)) +
            Math.floor(abundantExtra / 2);
        }
        const supplyChance = Math.min(
          0.45,
          (toolLevel >= 20 ? 0.12 + (toolLevel - 20) * 0.012 : 0) + treasureBonus,
        );
        if (supplyChance > 0 && this.random.chance(supplyChance)) {
          itemsGained.makananpet = 1 + (toolLevel >= 25 ? 1 : 0);
          if (treasureBonus > 0) enchantNotes.push("🎣 Treasure Catch (+Pakan)");
        }
        if (treasureBonus > 0 && this.random.chance(treasureBonus * 0.5)) {
          crateDropped = "common";
          enchantNotes.push("🎁 Treasure Catch (Common Crate)");
        }
        if (
          toolEnchant?.id === "treasure_catch" &&
          (toolEnchant.tier === "epic" || toolEnchant.tier === "mythic") &&
          this.random.chance(toolEnchant.tier === "mythic" ? 0.14 : 0.07)
        ) {
          const alchItem = this.random.chance(0.55) ? "ramuanpet" : "kapsulpet";
          itemsGained[alchItem] = 1;
          enchantNotes.push(`✨ Treasure Catch (+1 ${alchItem})`);
        }
      }

      const wearDelta = computeGearDurabilityWear(
        toolLevel,
        4,
        featured,
        this.random.chance(0.35),
      );
      let nextState = withToolsDurabilityDelta(
        withItemsDelta(withUpdatedCooldown(state, action, nowMs), itemsGained),
        { [toolKey]: wearDelta },
      );
      if (crateDropped) {
        nextState = withCrateDelta(nextState, crateDropped, 1);
      }

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          moneyBalance: { increment: moneyGained },
          totalMoneyEarned: { increment: moneyGained },
          experience: { increment: xpGained },
          rpgState: serializeRpgState(nextState),
        },
      });

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_EARN,
          amount: moneyGained,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: action,
        },
        tx,
      );

      return {
        action,
        moneyGained,
        xpGained,
        itemsGained,
        toolBonusPercent,
        toolLabel: toolKey === "pickaxe" ? "Pickaxe" : "Pancingan",
        toolLevel,
        currentMoney: updated.moneyBalance,
        enchantNote: enchantNotes.length > 0 ? enchantNotes.join(" | ") : null,
      };
    });
  }

  listCookRecipes() {
    return COOK_RECIPES;
  }

  async cookFood(
    groupJid: string,
    userJid: string,
    rawRecipeId: string,
    quantity = 1,
  ): Promise<CookResult> {
    if (!Number.isInteger(quantity) || quantity <= 0 || quantity > 50) {
      throw new AppUserError("Jumlah masakan harus antara 1 sampai 50.");
    }

    const recipe = COOK_RECIPE_MAP.get(rawRecipeId.trim().toLowerCase());
    if (!recipe) {
      const list = COOK_RECIPES.map((r) => r.id).join(", ");
      throw new AppUserError(`Resep "${rawRecipeId}" tidak dikenal. Resep tersedia: ${list}.`);
    }

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);

      const missing: string[] = [];
      const deltas: Record<string, number> = { [recipe.id]: quantity };
      for (const [ing, reqQty] of Object.entries(recipe.ingredients)) {
        const totalReq = reqQty * quantity;
        const owned = state.items[ing] ?? 0;
        if (owned < totalReq) {
          missing.push(`${ing} (${String(owned)}/${String(totalReq)})`);
        }
        deltas[ing] = -totalReq;
      }

      if (missing.length > 0) {
        throw new AppUserError(`Bahan kurang untuk memasak ${recipe.label}: ${missing.join(", ")}.`);
      }

      const nextState = withItemsDelta(state, deltas);
      const xpGained = recipe.xp * quantity;

      await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          experience: { increment: xpGained },
          rpgState: serializeRpgState(nextState),
        },
      });

      return {
        recipeId: recipe.id,
        recipeLabel: recipe.label,
        quantity,
        xpGained,
        totalOwned: nextState.items[recipe.id] ?? quantity,
        sellValueEach: recipe.sellPrice,
      };
    });
  }

  listAlchemyRecipes() {
    return ALCHEMY_RECIPES;
  }

  async craftAlchemyBatch(
    groupJid: string,
    userJid: string,
    rawRecipeId: string,
    quantity = 1,
  ): Promise<AlchemyCraftResult> {
    if (!Number.isInteger(quantity) || quantity <= 0 || quantity > 25) {
      throw new AppUserError("Jumlah racikan alkemis harus antara 1 sampai 25.");
    }

    const parsedId = normalizeAlchemyItemId(rawRecipeId);
    const recipe = parsedId ? ALCHEMY_RECIPE_MAP.get(parsedId) : undefined;
    if (!recipe) {
      const list = ALCHEMY_RECIPES.map((r) => r.id).join(", ");
      throw new AppUserError(`Resep alkemis "${rawRecipeId}" tidak dikenal. Pilihan: ${list}.`);
    }

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);

      const missing: string[] = [];
      const deltas: Record<string, number> = { [recipe.id]: quantity };
      const ingredientsUsed: Record<string, number> = {};
      for (const [ing, reqQty] of Object.entries(recipe.ingredients)) {
        const totalReq = reqQty * quantity;
        const owned = state.items[ing] ?? 0;
        if (owned < totalReq) {
          const label = SHOP_ITEM_MAP.get(ing)?.label ?? ing;
          missing.push(`${label} (${String(owned)}/${String(totalReq)})`);
        }
        deltas[ing] = -totalReq;
        ingredientsUsed[ing] = totalReq;
      }

      if (missing.length > 0) {
        throw new AppUserError(
          `Bahan kurang untuk meracik ${String(quantity)}x *${recipe.label}*: ${missing.join(", ")}.`,
        );
      }

      const nextState = withItemsDelta(state, deltas);
      const xpGained = applyGroupXpEvent(groupJid, recipe.xp * quantity);

      await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          experience: { increment: xpGained },
          rpgState: serializeRpgState(nextState),
        },
      });

      return {
        recipeId: recipe.id,
        recipeLabel: recipe.label,
        quantity,
        xpGained,
        totalOwned: nextState.items[recipe.id] ?? quantity,
        effectDesc: recipe.effectDesc,
        ingredientsUsed,
      };
    });
  }

  async useAlchemyItem(
    groupJid: string,
    userJid: string,
    rawItemId: string,
    targetArg?: string,
    quantity = 1,
    now: Date = new Date(),
  ): Promise<AlchemyUseResult> {
    const itemId = normalizeAlchemyItemId(rawItemId);
    if (!itemId) {
      const list = ALCHEMY_RECIPES.map((r) => r.id).join(", ");
      throw new AppUserError(`Item alkemis tidak dikenal. Pilihan: ${list}.`);
    }

    if (itemId === "batutempa") {
      throw new AppUserError(
        "Batu Tempa Alkemis dipakai langsung saat tempa enchant! Ketik: *.enchant <alat> batu* (contoh: *.enchant sword batu*).",
      );
    }

    if (!Number.isInteger(quantity) || quantity <= 0 || quantity > 20) {
      throw new AppUserError("Jumlah pemakaian item harus antara 1 sampai 20.");
    }

    const nowMs = now.getTime();
    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const owned = state.items[itemId] ?? 0;
      const spec = ALCHEMY_RECIPE_MAP.get(itemId);
      const label = spec?.label ?? itemId;

      if (owned <= 0) {
        throw new AppUserError(
          `Stok *${label}* kosong! Racik dulu di Lab Alkemis: *.racik ${itemId}*`,
        );
      }

      if (itemId === "elixir") {
        const ugdRem = getRemainingUgdMs(state, nowMs);
        if (state.hp >= MAX_PLAYER_HP && ugdRem === 0) {
          throw new AppUserError(
            "HP kamu sudah penuh (100/100) dan kamu sedang tidak dirawat di UGD!",
          );
        }
        const nextState = withClearedUgd(withHp(withItemDelta(state, "elixir", -1), MAX_PLAYER_HP));
        await tx.groupMemberProfile.update({
          where: { id: profile.id },
          data: { rpgState: serializeRpgState(nextState) },
        });
        return {
          itemId,
          itemLabel: label,
          quantityUsed: 1,
          remainingOwned: nextState.items.elixir ?? 0,
          hpAfter: MAX_PLAYER_HP,
          clearedUgd: ugdRem > 0,
          summaryText:
            ugdRem > 0
              ? `HP pulih penuh (${String(MAX_PLAYER_HP)}/100) & status UGD langsung sembuh total!`
              : `HP pulih penuh seketika menjadi ${String(MAX_PLAYER_HP)}/100!`,
        };
      }

      if (itemId === "kapsulpet") {
        const pet = normalizePetType(targetArg);
        if (!pet) {
          throw new AppUserError(
            "Sebutkan pet tujuan! Contoh: *.pakai kapsulpet naga* atau *.pakai kapsulpet phonix 3*",
          );
        }
        if (owned < quantity) {
          throw new AppUserError(
            `Stok *${label}* kurang (${String(owned)}/${String(quantity)}). Racik lagi lewat *.racik kapsulpet*!`,
          );
        }
        const curPet = state.pets[pet];
        const stage = clampPetStage(curPet.stage);
        const petLabel = getPetDisplayName(pet, stage);
        if (curPet.level <= 0) {
          throw new AppUserError(
            `Kamu belum memiliki pet *${PET_LABELS[pet]}* di kandang!`,
          );
        }
        if (curPet.level >= MAX_PET_LEVEL) {
          throw new AppUserError(
            `Pet *${petLabel}* sudah mencapai level maksimal (Lv.${String(MAX_PET_LEVEL)})!`,
          );
        }

        const weatherActive = isFlashWeatherActive(groupJid, "berkah_pet", nowMs);
        const expPerCapsule = Math.round(KAPSUL_PET_EXP * (weatherActive ? 1.3 : 1));
        let newLevel = curPet.level;
        let newExp = curPet.exp;
        let usedCount = 0;
        let petExpGained = 0;
        for (let i = 0; i < quantity; i += 1) {
          if (newLevel >= MAX_PET_LEVEL) break;
          usedCount += 1;
          petExpGained += expPerCapsule;
          const res = applyPetExpGain(newLevel, newExp, expPerCapsule, MAX_PET_LEVEL);
          newLevel = res.level;
          newExp = res.exp;
        }
        const hungerAfter = Math.min(100, curPet.hunger + usedCount * 25);
        const nextState = withPetState(withItemDelta(state, "kapsulpet", -usedCount), pet, {
          level: newLevel,
          exp: newExp,
          hunger: hungerAfter,
          stage,
        });
        await tx.groupMemberProfile.update({
          where: { id: profile.id },
          data: { rpgState: serializeRpgState(nextState) },
        });
        return {
          itemId,
          itemLabel: label,
          quantityUsed: usedCount,
          remainingOwned: nextState.items.kapsulpet ?? 0,
          petLabel,
          petOldLevel: curPet.level,
          petNewLevel: newLevel,
          petExpGained,
          summaryText: `${petLabel} menerima +${petExpGained.toLocaleString("id-ID")} EXP (Lv.${String(curPet.level)} -> Lv.${String(newLevel)})${weatherActive ? " [🐾 Berkah Pet +30%!]" : ""}`,
        };
      }

      // jampasir: reset cooldown 1 aksi RPG aktif (CD pakai 18 jam)
      const hgRem = getRemainingCooldownMs(state, "jampasir_use", HOURGLASS_USE_COOLDOWN_MS, nowMs);
      if (hgRem > 0) {
        throw new AppUserError(
          `Jam Pasir Alkemis masih mengisi ulang daya waktunya! Bisa dipakai lagi dalam *${formatRemainingDuration(hgRem)}*.`,
        );
      }

      const normTarget = (targetArg ?? "").trim().toLowerCase().replace(/^\./, "");
      const mapped = ALCHEMY_HOURGLASS_RESETTABLE[normTarget];
      if (!mapped) {
        throw new AppUserError(
          "Pilih aksi RPG yang ingin di-reset cooldown-nya!\nContoh: *.pakai jampasir kerja*, *.pakai jampasir nambang*, *.pakai jampasir fightnaga*, *.pakai jampasir fightoverlord*, *.pakai jampasir dungeon*",
        );
      }
      if (!(mapped.cooldownKey in state.cooldowns)) {
        throw new AppUserError(
          `Aksi *${mapped.label}* kamu sedang tidak memiliki cooldown aktif — tidak perlu memakai Jam Pasir!`,
        );
      }

      const nextState = withUpdatedCooldown(
        withClearedCooldown(withItemDelta(state, "jampasir", -1), mapped.cooldownKey),
        "jampasir_use",
        nowMs,
      );
      await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: { rpgState: serializeRpgState(nextState) },
      });
      return {
        itemId,
        itemLabel: label,
        quantityUsed: 1,
        remainingOwned: nextState.items.jampasir ?? 0,
        resetActionLabel: mapped.label,
        summaryText: `Cooldown *${mapped.label}* berhasil di-reset seketika! (Jam Pasir siap lagi dalam 18 jam).`,
      };
    });
  }

  listShopItems() {
    return SHOP_CATALOG;
  }

  async shopBuy(
    groupJid: string,
    userJid: string,
    rawItemId: string,
    quantity = 1,
    now: Date = new Date(),
  ): Promise<ShopTradeResult> {
    const res = await this.shopBuyBatch(groupJid, userJid, [{ itemId: rawItemId, quantity }], now);
    const first = res.items[0];
    if (!first) {
      throw new AppUserError("Item tidak ditemukan di toko.");
    }
    return {
      mode: "buy",
      itemId: first.itemId,
      itemLabel: first.itemLabel,
      quantity: first.quantity,
      totalMoney: res.totalMoney,
      currentMoney: res.currentMoney,
      remainingQty: first.remainingQty,
    };
  }

  async shopBuyBatch(
    groupJid: string,
    userJid: string,
    requests: readonly ShopBuyBatchRequest[],
    now: Date = new Date(),
  ): Promise<ShopBuyBatchResult> {
    if (requests.length === 0) {
      throw new AppUserError("Masukkan minimal 1 item yang ingin dibeli di toko.");
    }

    const aggregated = new Map<string, { spec: (typeof SHOP_CATALOG)[number]; quantity: number }>();
    for (const req of requests) {
      const normalizedId = req.itemId.trim().toLowerCase();
      const spec = SHOP_ITEM_MAP.get(normalizedId);
      if (!spec) {
        throw new AppUserError(
          `Item "${req.itemId}" tidak ada di toko. Ketik *.shop list* untuk lihat daftar barang.`,
        );
      }
      if (spec.buyPrice === null) {
        throw new AppUserError(
          `${spec.label} tidak dijual di toko. Dapatkan lewat .berkebon, .adventure, atau .masak!`,
        );
      }
      if (!Number.isInteger(req.quantity) || req.quantity <= 0 || req.quantity > MAX_SHOP_QTY) {
        throw new AppUserError(`Jumlah pembelian harus antara 1 sampai ${String(MAX_SHOP_QTY)}.`);
      }

      const prev = aggregated.get(spec.id);
      const nextQty = (prev?.quantity ?? 0) + req.quantity;
      if (nextQty > MAX_SHOP_QTY) {
        throw new AppUserError(
          `Total pembelian *${spec.label}* maksimal ${String(MAX_SHOP_QTY)} per transaksi.`,
        );
      }
      aggregated.set(spec.id, { spec, quantity: nextQty });
    }

    const orderList = Array.from(aggregated.values());
    let totalCost = 0n;
    let totalCratesRequested = 0;
    for (const entry of orderList) {
      totalCost += (entry.spec.buyPrice ?? 0n) * BigInt(entry.quantity);
      if (entry.spec.isCrate) {
        totalCratesRequested += entry.quantity;
      }
    }

    const todayKey = toWibDateKey(now);
    const correlationId = generateCorrelationId();
    const note =
      orderList.length === 1 && orderList[0]
        ? `shop_buy_${orderList[0].spec.id}x${String(orderList[0].quantity)}`
        : `shop_buy_batch:${orderList.map((o) => `${o.spec.id}x${String(o.quantity)}`).join(",")}`;

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      if (profile.moneyBalance < totalCost) {
        const labelText =
          orderList.length === 1 && orderList[0]
            ? `${String(orderList[0].quantity)}x ${orderList[0].spec.label}`
            : orderList.map((o) => `${String(o.quantity)}x ${o.spec.label}`).join(", ");
        throw new AppUserError(
          `Uang dompet kurang! Harga ${labelText} = ${formatRupiah(totalCost)}, dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      let nextState = parseRpgState(profile.rpgState);
      if (totalCratesRequested > 0) {
        const boughtToday =
          nextState.dailyShopCrateBuy.dateKey === todayKey ? nextState.dailyShopCrateBuy.count : 0;
        const remainingQuota = Math.max(0, MAX_DAILY_SHOP_CRATE_BUY - boughtToday);
        if (totalCratesRequested > remainingQuota) {
          throw new AppUserError(
            remainingQuota <= 0
              ? `Batas pembelian peti di toko hari ini sudah habis (${String(MAX_DAILY_SHOP_CRATE_BUY)}/${String(MAX_DAILY_SHOP_CRATE_BUY)} peti, reset 00:00 WIB). Cari peti tambahan lewat *.adventure*, *.fight*, *.world*, atau *.ekspedisipet*!`
              : `Batas beli peti di toko tersisa *${String(remainingQuota)} peti* lagi hari ini (maks ${String(MAX_DAILY_SHOP_CRATE_BUY)}/hari WIB).`,
          );
        }
        nextState = withDailyShopCrateBuy(
          nextState,
          todayKey,
          boughtToday + totalCratesRequested,
        );
      }

      const itemDeltas: Record<string, number> = {};
      for (const entry of orderList) {
        if (entry.spec.isCrate) {
          nextState = withCrateDelta(nextState, entry.spec.isCrate, entry.quantity);
        } else {
          itemDeltas[entry.spec.id] = (itemDeltas[entry.spec.id] ?? 0) + entry.quantity;
        }
      }
      if (Object.keys(itemDeltas).length > 0) {
        nextState = withItemsDelta(nextState, itemDeltas);
      }

      const debitRes = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: totalCost } },
        data: {
          moneyBalance: { decrement: totalCost },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (debitRes.count === 0) {
        throw new AppUserError("Uang dompet tidak cukup saat memproses pembelian.");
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
        items: orderList.map((entry) => ({
          itemId: entry.spec.id,
          itemLabel: entry.spec.label,
          quantity: entry.quantity,
          subtotalMoney: (entry.spec.buyPrice ?? 0n) * BigInt(entry.quantity),
          remainingQty: entry.spec.isCrate
            ? nextState.crates[entry.spec.isCrate]
            : (nextState.items[entry.spec.id] ?? 0),
        })),
        totalMoney: totalCost,
        currentMoney: updated.moneyBalance,
      };
    });
  }

  async shopSell(
    groupJid: string,
    userJid: string,
    rawItemId: string,
    qtyOrAll: number | "all",
  ): Promise<ShopTradeResult> {
    if (
      qtyOrAll !== "all" &&
      (!Number.isInteger(qtyOrAll) || qtyOrAll <= 0 || qtyOrAll > MAX_SHOP_QTY)
    ) {
      throw new AppUserError(`Jumlah jual harus antara 1 sampai ${String(MAX_SHOP_QTY)} atau 'all'.`);
    }

    const spec = SHOP_ITEM_MAP.get(rawItemId.trim().toLowerCase());
    if (!spec) {
      throw new AppUserError(`Item "${rawItemId}" tidak ditemukan di daftar toko.`);
    }

    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const owned = spec.isCrate ? state.crates[spec.isCrate] : (state.items[spec.id] ?? 0);
      const qtyToSell = qtyOrAll === "all" ? owned : qtyOrAll;

      if (owned <= 0 || qtyToSell <= 0 || qtyToSell > owned) {
        throw new AppUserError(`Kamu hanya punya ${String(owned)}x ${spec.label} di tas.`);
      }

      const rawProceeds = spec.sellPrice * BigInt(qtyToSell);
      const proceeds = clampMoneyCredit(profile.moneyBalance, rawProceeds);
      const nextState = spec.isCrate
        ? withCrateDelta(state, spec.isCrate, -qtyToSell)
        : withItemDelta(state, spec.id, -qtyToSell);

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          moneyBalance: { increment: proceeds },
          totalMoneyEarned: { increment: proceeds },
          rpgState: serializeRpgState(nextState),
        },
      });

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_EARN,
          amount: proceeds,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `shop_sell_${spec.id}x${String(qtyToSell)}`,
        },
        tx,
      );

      const remainingQty = spec.isCrate
        ? nextState.crates[spec.isCrate]
        : (nextState.items[spec.id] ?? 0);

      return {
        mode: "sell",
        itemId: spec.id,
        itemLabel: spec.label,
        quantity: qtyToSell,
        totalMoney: proceeds,
        currentMoney: updated.moneyBalance,
        remainingQty,
      };
    });
  }

  async shopSellAll(
    groupJid: string,
    userJid: string,
    scope: ShopSellAllScope = "food",
  ): Promise<ShopSellAllResult> {
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const itemDeltas: Record<string, number> = {};
      const itemsSold: ShopSellAllResult["itemsSold"] = [];
      let totalQuantity = 0;
      let rawProceeds = 0n;

      for (const spec of SHOP_CATALOG) {
        const matchesScope =
          scope === "food"
            ? spec.category === "food"
            : scope === "material"
              ? spec.category === "material"
              : spec.category === "food" || spec.category === "material";
        if (!matchesScope || spec.isCrate) continue;

        const qty = state.items[spec.id] ?? 0;
        if (qty <= 0) continue;

        const subtotal = spec.sellPrice * BigInt(qty);
        itemDeltas[spec.id] = -qty;
        itemsSold.push({
          itemId: spec.id,
          itemLabel: spec.label,
          quantity: qty,
          subtotalMoney: subtotal,
        });
        totalQuantity += qty;
        rawProceeds += subtotal;
      }

      if (itemsSold.length === 0) {
        if (scope === "food") {
          throw new AppUserError(
            "Tidak ada hasil buruan/masakan/buah di tas untuk dijual. (Supplies, peti & bahan crafting tetap aman; pakai *.shop sellall bahan* untuk menjual bahan tambang/kayu).",
          );
        }
        if (scope === "material") {
          throw new AppUserError("Tidak ada bahan crafting (kayu/batu/besi/emas/berlian) di tas untuk dijual.");
        }
        throw new AppUserError(
          "Tidak ada item makanan atau bahan crafting di tas untuk dijual.",
        );
      }

      const proceeds = clampMoneyCredit(profile.moneyBalance, rawProceeds);
      const nextState = withItemsDelta(state, itemDeltas);

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          moneyBalance: { increment: proceeds },
          totalMoneyEarned: { increment: proceeds },
          rpgState: serializeRpgState(nextState),
        },
      });

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_EARN,
          amount: proceeds,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `shop_sellall_${scope}`,
        },
        tx,
      );

      return {
        scope,
        itemsSold,
        totalQuantity,
        totalMoney: proceeds,
        currentMoney: updated.moneyBalance,
      };
    });
  }

  async craftTool(groupJid: string, userJid: string, tool: ToolType): Promise<ToolForgeResult> {
    const res = await this.craftToolsBatch(groupJid, userJid, tool);
    const entry = res.crafted[0];
    if (!entry) {
      throw new AppUserError("Gagal membuat alat.");
    }
    return {
      mode: "craft",
      toolId: entry.toolId,
      toolLabel: entry.toolLabel,
      newLevel: entry.newLevel,
      durability: 100,
      moneySpent: entry.moneySpent,
      currentMoney: res.currentMoney,
    };
  }

  async craftToolsBatch(
    groupJid: string,
    userJid: string,
    target: ToolType | "all",
  ): Promise<ToolCraftBatchResult> {
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);

      const candidates: ToolType[] =
        target === "all"
          ? TOOL_TYPES.filter((t) => state.tools[t].level <= 0)
          : [target];

      if (candidates.length === 0) {
        throw new AppUserError(
          "Semua alat (Pedang, Armor, Pickaxe, Pancingan) sudah kamu miliki! Gunakan *.upgrade <alat> [jml|max]*.",
        );
      }

      if (target !== "all" && state.tools[target].level > 0) {
        const spec = TOOL_SPECS[target];
        throw new AppUserError(
          `Kamu sudah punya ${spec.label} (Lv. ${String(state.tools[target].level)}). Gunakan *.upgrade ${target}* untuk menaikkan levelnya!`,
        );
      }

      let totalMoneyCost = 0n;
      const totalMaterials: Record<string, number> = {};
      for (const toolId of candidates) {
        const spec = TOOL_SPECS[toolId];
        totalMoneyCost += spec.craftCostMoney;
        for (const [mat, qty] of Object.entries(spec.craftMaterials)) {
          totalMaterials[mat] = (totalMaterials[mat] ?? 0) + qty;
        }
      }

      if (profile.moneyBalance < totalMoneyCost) {
        const label =
          candidates.length === 1 && candidates[0]
            ? TOOL_SPECS[candidates[0]].label
            : `${String(candidates.length)} alat sekaligus`;
        throw new AppUserError(
          `Biaya craft ${label} adalah ${formatRupiah(totalMoneyCost)}, dompetmu baru ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const missing: string[] = [];
      const deltas: Record<string, number> = {};
      for (const [mat, reqQty] of Object.entries(totalMaterials)) {
        const owned = state.items[mat] ?? 0;
        if (owned < reqQty) {
          missing.push(`${mat} (${String(owned)}/${String(reqQty)})`);
        }
        deltas[mat] = -reqQty;
      }
      if (missing.length > 0) {
        const label =
          candidates.length === 1 && candidates[0]
            ? TOOL_SPECS[candidates[0]].label
            : `${String(candidates.length)} alat sekaligus`;
        throw new AppUserError(`Bahan kurang untuk craft ${label}: ${missing.join(", ")}.`);
      }

      let nextState = withItemsDelta(state, deltas);
      const crafted: ToolCraftBatchResult["crafted"] = [];
      for (const toolId of candidates) {
        const spec = TOOL_SPECS[toolId];
        nextState = withToolState(nextState, toolId, { level: 1, durability: 100 });
        crafted.push({
          toolId,
          toolLabel: spec.label,
          newLevel: 1,
          moneySpent: spec.craftCostMoney,
        });
      }

      const xpGained = 120 * crafted.length;
      const debitRes = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: totalMoneyCost } },
        data: {
          moneyBalance: { decrement: totalMoneyCost },
          experience: { increment: xpGained },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (debitRes.count === 0) {
        throw new AppUserError("Uang dompet tidak cukup saat membuat alat.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -totalMoneyCost,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note:
            crafted.length === 1 && crafted[0]
              ? `craft_${crafted[0].toolId}`
              : `craft_all:${crafted.map((c) => c.toolId).join(",")}`,
        },
        tx,
      );

      return {
        crafted,
        totalMoneySpent: totalMoneyCost,
        materialsUsed: totalMaterials,
        xpGained,
        currentMoney: updated.moneyBalance,
      };
    });
  }

  async upgradeTool(groupJid: string, userJid: string, tool: ToolType): Promise<ToolForgeResult> {
    const res = await this.upgradeToolBatch(groupJid, userJid, tool, 1);
    return {
      mode: "upgrade",
      toolId: res.toolId,
      toolLabel: res.toolLabel,
      newLevel: res.newLevel,
      durability: res.durability,
      moneySpent: res.totalMoneySpent,
      currentMoney: res.currentMoney,
    };
  }

  async upgradeToolBatch(
    groupJid: string,
    userJid: string,
    tool: ToolType,
    stepsOrMax: number | "max" = 1,
  ): Promise<ToolUpgradeBatchResult> {
    if (
      stepsOrMax !== "max" &&
      (!Number.isInteger(stepsOrMax) || stepsOrMax <= 0 || stepsOrMax > MAX_TOOL_LEVEL)
    ) {
      throw new AppUserError(
        `Jumlah upgrade harus antara 1 sampai ${String(MAX_TOOL_LEVEL)} atau 'max'.`,
      );
    }

    const spec = TOOL_SPECS[tool];
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const current = state.tools[tool];

      if (current.level <= 0) {
        throw new AppUserError(
          `Kamu belum punya ${spec.label}. Buat dulu dengan *.craft ${tool}*!`,
        );
      }
      if (current.level >= MAX_TOOL_LEVEL) {
        throw new AppUserError(
          `${spec.label} kamu sudah mencapai level maksimal (Lv. ${String(MAX_TOOL_LEVEL)})!`,
        );
      }

      const remainingLevels = MAX_TOOL_LEVEL - current.level;
      if (stepsOrMax !== "max" && stepsOrMax > remainingLevels) {
        throw new AppUserError(
          `${spec.label} saat ini Lv.${String(current.level)} — sisa upgrade hingga Lv.${String(MAX_TOOL_LEVEL)} hanya *${String(remainingLevels)} level*. Gunakan *.upgrade ${tool} max* atau masukkan <= ${String(remainingLevels)}.`,
        );
      }

      const maxTargetSteps = stepsOrMax === "max" ? remainingLevels : stepsOrMax;
      let runningMoney = profile.moneyBalance;
      const runningItems: Record<string, number> = { ...state.items };
      const materialsUsed: Record<string, number> = {};
      let totalMoneyCost = 0n;
      let totalXpGained = 0;
      let levelsGained = 0;
      let stoppedReason: ToolUpgradeBatchResult["stoppedReason"] = "reached_target";

      for (let step = 0; step < maxTargetSteps; step += 1) {
        const nextLevel = current.level + levelsGained + 1;
        const stepReq = getToolUpgradeRequirements(tool, nextLevel);
        const stepMoney = stepReq.moneyCost;
        const stepMissing: string[] = [];

        for (const [mat, reqQty] of Object.entries(stepReq.materials)) {
          const owned = runningItems[mat] ?? 0;
          if (owned < reqQty) {
            stepMissing.push(`${mat} (${String(owned)}/${String(reqQty)})`);
          }
        }

        if (runningMoney < stepMoney || stepMissing.length > 0) {
          if (stepsOrMax !== "max" || levelsGained === 0) {
            if (runningMoney < stepMoney && levelsGained === 0) {
              throw new AppUserError(
                `Biaya upgrade ${spec.label} ke Lv. ${String(nextLevel)} adalah ${formatRupiah(stepMoney)}, dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
              );
            }
            if (stepMissing.length > 0 && levelsGained === 0) {
              throw new AppUserError(
                `Bahan kurang untuk upgrade ${spec.label} ke Lv. ${String(nextLevel)}: ${stepMissing.join(", ")}.`,
              );
            }
            if (runningMoney < stepMoney) {
              const totalNeededSoFar = totalMoneyCost + stepMoney;
              throw new AppUserError(
                `Dompet kurang untuk upgrade +${String(maxTargetSteps)} level ke Lv.${String(current.level + maxTargetSteps)} (kurang untuk tahap Lv.${String(nextLevel)}, butuh minimal ${formatRupiah(totalNeededSoFar)}).`,
              );
            }
            throw new AppUserError(
              `Bahan kurang saat tahap upgrade ke Lv.${String(nextLevel)}: ${stepMissing.join(", ")}.`,
            );
          }

          stoppedReason = "insufficient_resources";
          break;
        }

        runningMoney -= stepMoney;
        totalMoneyCost += stepMoney;
        totalXpGained += 150 * nextLevel;
        for (const [mat, reqQty] of Object.entries(stepReq.materials)) {
          runningItems[mat] = (runningItems[mat] ?? 0) - reqQty;
          materialsUsed[mat] = (materialsUsed[mat] ?? 0) + reqQty;
        }
        levelsGained += 1;
      }

      const finalLevel = current.level + levelsGained;
      if (finalLevel >= MAX_TOOL_LEVEL) {
        stoppedReason = "max_level";
      }

      const itemDeltas: Record<string, number> = {};
      for (const [mat, qty] of Object.entries(materialsUsed)) {
        itemDeltas[mat] = -qty;
      }

      const nextState = withToolState(withItemsDelta(state, itemDeltas), tool, {
        level: finalLevel,
        durability: 100,
        enchant: current.enchant ?? null,
      });

      const debitRes = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: totalMoneyCost } },
        data: {
          moneyBalance: { decrement: totalMoneyCost },
          experience: { increment: totalXpGained },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (debitRes.count === 0) {
        throw new AppUserError("Uang dompet tidak cukup saat upgrade alat.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -totalMoneyCost,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note:
            levelsGained === 1
              ? `upgrade_${tool}_lv${String(finalLevel)}`
              : `upgrade_${tool}_lv${String(current.level)}_to_${String(finalLevel)}`,
        },
        tx,
      );

      return {
        toolId: tool,
        toolLabel: spec.label,
        oldLevel: current.level,
        newLevel: finalLevel,
        levelsGained,
        durability: 100,
        totalMoneySpent: totalMoneyCost,
        materialsUsed,
        xpGained: totalXpGained,
        stoppedReason,
        currentMoney: updated.moneyBalance,
      };
    });
  }

  async getEnchantOverview(groupJid: string, userJid: string): Promise<EnchantOverviewResult> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);

    const tools: EnchantOverviewEntry[] = TOOL_TYPES.map((toolId) => {
      const toolState = state.tools[toolId];
      const enchants = getToolEnchantsForTool(toolId);
      const curSpec = toolState.enchant ? findToolEnchantSpec(toolId, toolState.enchant.id) : null;
      return {
        id: toolId,
        label: TOOL_SPECS[toolId].label,
        level: toolState.level,
        durability: toolState.durability,
        eligible: toolState.level >= ENCHANT_MIN_TOOL_LEVEL,
        currentEnchantTag: toolState.enchant ? formatToolEnchantTag(toolId, toolState.enchant) : null,
        currentEnchantEffect:
          curSpec && toolState.enchant ? curSpec.effectByTier[toolState.enchant.tier] : null,
        availableEnchants: enchants.map((e) => ({
          id: e.id,
          name: e.name,
          rareEffect: e.effectByTier.rare,
          epicEffect: e.effectByTier.epic,
          mythicEffect: e.effectByTier.mythic,
        })),
      };
    });

    return {
      minToolLevel: ENCHANT_MIN_TOOL_LEVEL,
      costMoney: TOOL_ENCHANT_MONEY_COST,
      materials: { ...TOOL_ENCHANT_MATERIALS },
      forgeStoneCount: state.items.batutempa ?? 0,
      moneyBalance: profile.moneyBalance,
      items: { ...state.items },
      tools,
    };
  }

  async enchantTool(
    groupJid: string,
    userJid: string,
    tool: ToolType,
    useAlchemyStone = false,
  ): Promise<EnchantToolResult> {
    const spec = TOOL_SPECS[tool];
    const pool = getToolEnchantsForTool(tool);
    const fallbackEnchant = pool[0];
    if (!fallbackEnchant) {
      throw new AppUserError(`Alat ${spec.label} belum memiliki daftar enchant.`);
    }

    const chosen = pool[this.random.intBetween(0, pool.length - 1)] ?? fallbackEnchant;
    const tierRoll = this.random.intBetween(1, 100);
    const tier: ToolEnchantTier = useAlchemyStone
      ? tierRoll <= 27
        ? "rare"
        : tierRoll <= 72
          ? "epic"
          : "mythic"
      : tierRoll <= 62
        ? "rare"
        : tierRoll <= 90
          ? "epic"
          : "mythic";
    const xpGained = applyGroupXpEvent(groupJid, 350);
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const current = state.tools[tool];

      if (current.level <= 0) {
        throw new AppUserError(`Kamu belum punya ${spec.label}. Buat dulu lewat *.craft ${tool}*!`);
      }
      if (current.level < ENCHANT_MIN_TOOL_LEVEL) {
        throw new AppUserError(
          `Syarat tempa *.enchant* minimal ${spec.label} *Lv.${String(ENCHANT_MIN_TOOL_LEVEL)}* (milikmu baru Lv.${String(current.level)}). Upgrade dulu via *.upgrade ${tool}*!`,
        );
      }

      const reqMaterials: Record<string, number> = {
        ...TOOL_ENCHANT_MATERIALS,
        ...(useAlchemyStone ? { batutempa: 1 } : {}),
      };
      const missing: string[] = [];
      const deltas: Record<string, number> = {};
      for (const [matId, reqQty] of Object.entries(reqMaterials)) {
        const have = state.items[matId] ?? 0;
        if (have < reqQty) {
          const matLabel = SHOP_ITEM_MAP.get(matId)?.label ?? matId;
          missing.push(`${matLabel} (${String(have)}/${String(reqQty)})`);
        }
        deltas[matId] = -reqQty;
      }
      if (missing.length > 0) {
        throw new AppUserError(
          `Bahan tempa enchant kurang: ${missing.join(", ")}. Kumpulkan lewat *.nambang*, *.nebang*, *.racik*, atau *.shop*!`,
        );
      }
      if (profile.moneyBalance < TOOL_ENCHANT_MONEY_COST) {
        throw new AppUserError(
          `Biaya tempa enchant adalah ${formatRupiah(TOOL_ENCHANT_MONEY_COST)}, dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const previousEnchantTag = current.enchant
        ? formatToolEnchantTag(tool, current.enchant)
        : null;
      const nextState = withToolState(withItemsDelta(state, deltas), tool, {
        level: current.level,
        durability: current.durability,
        enchant: { id: chosen.id, tier },
      });

      const debitRes = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: TOOL_ENCHANT_MONEY_COST } },
        data: {
          moneyBalance: { decrement: TOOL_ENCHANT_MONEY_COST },
          experience: { increment: xpGained },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (debitRes.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup saat menempakan enchant alat.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -TOOL_ENCHANT_MONEY_COST,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `enchant_${tool}_${chosen.id}_${tier}${useAlchemyStone ? "_batu" : ""}`,
        },
        tx,
      );

      return {
        toolId: tool,
        toolLabel: spec.label,
        toolLevel: current.level,
        enchantId: chosen.id,
        enchantName: chosen.name,
        tier,
        tierLabel: TOOL_ENCHANT_TIER_LABELS[tier],
        tag: formatToolEnchantTag(tool, { id: chosen.id, tier }),
        effect: chosen.effectByTier[tier],
        previousEnchantTag,
        usedForgeStone: useAlchemyStone,
        moneySpent: TOOL_ENCHANT_MONEY_COST,
        materialsSpent: reqMaterials,
        xpGained,
        currentMoney: updated.moneyBalance,
      };
    });
  }

  async repairTools(
    groupJid: string,
    userJid: string,
    target: ToolType | "all" = "all",
  ): Promise<ToolRepairResult> {
    const correlationId = generateCorrelationId();
    const targetTools: readonly ToolType[] = target === "all" ? TOOL_TYPES : [target];

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);

      const entries: ToolRepairEntry[] = [];
      let totalMoneyCost = 0n;
      const totalMaterials: Record<string, number> = {};
      let nextState = state;

      for (const toolId of targetTools) {
        const cur = state.tools[toolId];
        if (cur.level <= 0 || cur.durability >= 100) {
          continue;
        }
        const quote = calculateToolRepairQuote(toolId, cur.level, cur.durability, state);
        totalMoneyCost += quote.moneyCost;
        for (const [mat, qty] of Object.entries(quote.materials)) {
          totalMaterials[mat] = (totalMaterials[mat] ?? 0) + qty;
        }
        nextState = withToolState(nextState, toolId, { level: cur.level, durability: 100 });
        entries.push({
          toolId,
          toolLabel: TOOL_SPECS[toolId].label,
          level: cur.level,
          durabilityBefore: cur.durability,
          durabilityAfter: 100,
          moneyCost: quote.moneyCost,
          materialsUsed: quote.materials,
        });
      }

      if (entries.length === 0) {
        const ownedAny = targetTools.some((t) => state.tools[t].level > 0);
        throw new AppUserError(
          ownedAny
            ? "Semua alat yang dipilih masih dalam kondisi prima (Durability 100%)."
            : target === "all"
              ? "Kamu belum memiliki alat apapun. Buat dulu dengan *.craft <alat>*!"
              : `Kamu belum memiliki ${TOOL_SPECS[target].label}. Buat dulu dengan *.craft ${target}*!`,
        );
      }

      if (profile.moneyBalance < totalMoneyCost) {
        throw new AppUserError(
          `Biaya perbaikan adalah ${formatRupiah(totalMoneyCost)}, dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const missing: string[] = [];
      const matDeltas: Record<string, number> = {};
      for (const [mat, reqQty] of Object.entries(totalMaterials)) {
        const owned = state.items[mat] ?? 0;
        if (owned < reqQty) {
          missing.push(`${mat} (${String(owned)}/${String(reqQty)})`);
        }
        matDeltas[mat] = -reqQty;
      }
      if (missing.length > 0) {
        throw new AppUserError(`Bahan kurang untuk perbaikan alat: ${missing.join(", ")}.`);
      }

      nextState = withItemsDelta(nextState, matDeltas);

      const debitRes = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: totalMoneyCost } },
        data: {
          moneyBalance: { decrement: totalMoneyCost },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (debitRes.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup saat memperbaiki alat.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      if (totalMoneyCost > 0n) {
        await this.txRepo.create(
          {
            profileId: profile.id,
            groupJid,
            userJid,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.RPG_LOSS,
            amount: -totalMoneyCost,
            balanceBefore: profile.moneyBalance,
            balanceAfter: updated.moneyBalance,
            correlationId,
            note: `repair_${target}`,
          },
          tx,
        );
      }

      return {
        repaired: entries,
        totalMoneyCost,
        totalMaterialsUsed: totalMaterials,
        currentMoney: updated.moneyBalance,
      };
    });
  }

  async getPetEvolutionOverview(
    groupJid: string,
    userJid: string,
  ): Promise<PetEvolutionOverviewResult> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);

    const entries: PetEvolutionOverviewEntry[] = PET_TYPES.map((petId) => {
      const pet = state.pets[petId];
      const stage = clampPetStage(pet.stage);
      const path = PET_EVOLUTION_PATHS[petId];
      const perkSpec = PET_SPECIES_PERKS[petId];
      const next = getNextPetEvolutionSpec(petId, stage);
      const owned = pet.level > 0;
      const hasAllMaterials =
        next !== null &&
        Object.entries(next.materials).every(([k, qty]) => (state.items[k] ?? 0) >= qty);
      const readyAll =
        owned &&
        next !== null &&
        pet.level >= next.minPetLevel &&
        profile.moneyBalance >= next.costMoney &&
        hasAllMaterials;

      return {
        id: petId,
        owned,
        level: pet.level,
        stage,
        currentName: getPetDisplayName(petId, stage),
        currentPower: calculateFeaturedPetPower(pet.level, stage),
        perkTitle: perkSpec.title,
        currentPerk: perkSpec.perkSummaryByStage[stage],
        stages: path.map((s) => ({
          stage: s.stage,
          name: s.name,
          minPetLevel: s.minPetLevel,
          costMoney: s.costMoney,
          materials: { ...s.materials },
          powerMultiplier: s.powerMultiplier,
          perkSummary: perkSpec.perkSummaryByStage[s.stage],
        })),
        nextStage: next
          ? {
              stage: next.stage,
              name: next.name,
              minPetLevel: next.minPetLevel,
              costMoney: next.costMoney,
              materials: { ...next.materials },
              readyByLevel: owned && pet.level >= next.minPetLevel,
              readyAllRequirements: readyAll,
            }
          : null,
      };
    });

    return {
      moneyBalance: profile.moneyBalance,
      items: { ...state.items },
      entries,
    };
  }

  async evolvePet(groupJid: string, userJid: string, pet: PetType): Promise<PetEvolutionResult> {
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const cur = state.pets[pet];
      const oldStage = clampPetStage(cur.stage);
      const oldName = getPetDisplayName(pet, oldStage);

      if (cur.level <= 0) {
        throw new AppUserError(
          `Kamu belum memiliki pet *${PET_LABELS[pet]}*! Dapatkan dulu lewat *.petshop*, *.telurpet*, *.open*, atau *.fight${pet}*.`,
        );
      }

      if (state.petExpedition?.pet === pet) {
        throw new AppUserError(
          `Pet *${oldName}* sedang menjalankan ekspedisi! Klaim atau tunggu ekspedisi selesai sebelum berevolusi.`,
        );
      }

      const nextSpec = getNextPetEvolutionSpec(pet, oldStage);
      if (!nextSpec) {
        throw new AppUserError(
          `Pet *${oldName}* sudah mencapai tahap evolusi maksimal (*Stage ${String(MAX_PET_STAGE)}*)!`,
        );
      }

      if (cur.level < nextSpec.minPetLevel) {
        throw new AppUserError(
          `Syarat evolusi ke *${nextSpec.name}* minimal Pet Lv.${String(nextSpec.minPetLevel)} (level saat ini Lv.${String(cur.level)}).`,
        );
      }

      const missingMats: string[] = [];
      for (const [matId, qty] of Object.entries(nextSpec.materials)) {
        const have = state.items[matId] ?? 0;
        if (have < qty) {
          const matLabel = SHOP_ITEM_MAP.get(matId)?.label ?? matId;
          missingMats.push(`${matLabel} (${String(have)}/${String(qty)})`);
        }
      }
      if (missingMats.length > 0) {
        throw new AppUserError(
          `Bahan ritual evolusi *${nextSpec.name}* kurang: ${missingMats.join(", ")}. Cari lewat *.nambang*, *.ekspedisipet*, atau beli di *.shop*!`,
        );
      }

      if (profile.moneyBalance < nextSpec.costMoney) {
        throw new AppUserError(
          `Biaya ritual evolusi *${nextSpec.name}* adalah ${formatRupiah(nextSpec.costMoney)}, dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const materialDeltas: Record<string, number> = {};
      for (const [matId, qty] of Object.entries(nextSpec.materials)) {
        materialDeltas[matId] = -qty;
      }

      const oldPower = calculateFeaturedPetPower(cur.level, oldStage);
      const newPower = calculateFeaturedPetPower(cur.level, nextSpec.stage);
      const xpGained = applyGroupXpEvent(groupJid, nextSpec.stage * 150);

      let nextState = withItemsDelta(state, materialDeltas);
      nextState = withPetState(nextState, pet, {
        level: cur.level,
        exp: cur.exp,
        hunger: 100,
        stage: nextSpec.stage,
      });

      const debitRes = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: nextSpec.costMoney } },
        data: {
          moneyBalance: { decrement: nextSpec.costMoney },
          experience: { increment: xpGained },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (debitRes.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup saat memproses ritual evolusi pet.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -nextSpec.costMoney,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `pet_evolve_${pet}_s${String(nextSpec.stage)}`,
        },
        tx,
      );

      const perkSpec = PET_SPECIES_PERKS[pet];
      return {
        pet,
        oldName,
        newName: nextSpec.name,
        oldStage,
        newStage: nextSpec.stage,
        petLevel: cur.level,
        oldPower,
        newPower,
        perkTitle: perkSpec.title,
        perkSummary: perkSpec.perkSummaryByStage[nextSpec.stage],
        moneySpent: nextSpec.costMoney,
        materialsSpent: { ...nextSpec.materials },
        xpGained,
        currentMoney: updated.moneyBalance,
      };
    });
  }

  async openCrate(
    groupJid: string,
    userJid: string,
    crate: CrateType,
    requestedCount = 1,
  ): Promise<OpenCrateResult> {
    if (!Number.isInteger(requestedCount) || requestedCount <= 0 || requestedCount > MAX_OPEN_CRATE_BATCH) {
      throw new AppUserError(`Jumlah buka peti harus antara 1 sampai ${String(MAX_OPEN_CRATE_BATCH)}.`);
    }

    const spec = CRATE_LOOT_SPECS[crate];
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const owned = state.crates[crate];

      if (owned < requestedCount) {
        throw new AppUserError(
          `Kamu hanya punya ${String(owned)}x ${spec.label}. Beli di *.shop buy ${crate} 1* atau cari di *.adventure*!`,
        );
      }

      let rawMoney = 0n;
      let xpGained = 0;
      const itemsGained: Record<string, number> = {};
      const petsGained: OpenCrateResult["petsGained"] = [];
      let nextState = withCrateDelta(state, crate, -requestedCount);

      for (let i = 0; i < requestedCount; i += 1) {
        rawMoney += BigInt(this.random.intBetween(spec.minMoney, spec.maxMoney));
        xpGained += spec.xp;

        const poolCandidates = [...spec.itemPool];
        const rolls = Math.min(Math.max(1, spec.itemRolls), poolCandidates.length);
        for (let r = 0; r < rolls; r += 1) {
          const pickIdx = this.random.intBetween(0, poolCandidates.length - 1);
          const chosenItem = poolCandidates.splice(pickIdx, 1)[0] ?? spec.itemPool[0];
          if (chosenItem) {
            const qty = this.random.intBetween(chosenItem.min, chosenItem.max);
            itemsGained[chosenItem.id] = (itemsGained[chosenItem.id] ?? 0) + qty;
          }
        }

        if (this.random.chance(spec.petChance)) {
          const pet =
            spec.petPool[this.random.intBetween(0, spec.petPool.length - 1)] ?? spec.petPool[0];
          if (pet) {
            const cur = nextState.pets[pet];
            const unlocked = cur.level === 0;
            const newLevel = Math.min(MAX_PET_LEVEL, cur.level + 1);
            nextState = withPetState(nextState, pet, {
              level: newLevel,
              exp: cur.exp,
              hunger: 100,
              stage: cur.stage,
            });
            petsGained.push({
              pet,
              petLabel: getPetDisplayName(pet, nextState.pets[pet].stage),
              newLevel,
              unlocked,
            });
          }
        }
      }

      nextState = withItemsDelta(nextState, itemsGained);
      // Uang crate TIDAK dikalikan level agar mustahil menjadi exploit cetak uang (.shop buy -> .open)
      const moneyGained = clampMoneyCredit(profile.moneyBalance, rawMoney);

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          moneyBalance: { increment: moneyGained },
          totalMoneyEarned: { increment: moneyGained },
          experience: { increment: xpGained },
          rpgState: serializeRpgState(nextState),
        },
      });

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_EARN,
          amount: moneyGained,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `open_${crate}x${String(requestedCount)}`,
        },
        tx,
      );

      return {
        crate,
        crateLabel: spec.label,
        openedCount: requestedCount,
        moneyGained,
        xpGained,
        itemsGained,
        petsGained,
        currentMoney: updated.moneyBalance,
      };
    });
  }

  async careForPet(
    groupJid: string,
    userJid: string,
    pet: PetType,
    mode: "feed" | "ramuan",
    requestedQuantity: number | "all" = 1,
  ): Promise<PetCareResult> {
    const supplyKey = mode === "feed" ? "makananpet" : "ramuanpet";
    const supplyLabel = mode === "feed" ? "Pakan Pet (makananpet)" : "Ramuan Kuat Pet (ramuanpet)";
    const useAll = requestedQuantity === "all";

    if (!useAll && (!Number.isInteger(requestedQuantity) || requestedQuantity <= 0 || requestedQuantity > MAX_PET_CARE_BATCH)) {
      throw new AppUserError(
        `Jumlah ${mode} harus antara 1 sampai ${String(MAX_PET_CARE_BATCH)} (atau gunakan *all*).`,
      );
    }

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const currentPet = state.pets[pet];
      const stage = clampPetStage(currentPet.stage);
      const petLabel = getPetDisplayName(pet, stage);

      if (currentPet.level <= 0) {
        throw new AppUserError(
          `Kamu belum memiliki pet *${PET_LABELS[pet]}*. Dapatkan dari *.open* peti atau menang *.fight${pet}*!`,
        );
      }

      const ownedSupply = state.items[supplyKey] ?? 0;
      if (ownedSupply <= 0) {
        throw new AppUserError(
          `Stok ${supplyLabel} kosong! Beli dulu dengan *.shop buy ${supplyKey} 5*`,
        );
      }

      if (!useAll && ownedSupply < requestedQuantity) {
        throw new AppUserError(
          `Stok ${supplyLabel} kurang! Diminta *${String(requestedQuantity)}*, stokmu baru *${String(ownedSupply)}*. Beli dulu di *.shop buy ${supplyKey}*!`,
        );
      }

      if (mode === "ramuan" && currentPet.level >= MAX_PET_LEVEL) {
        throw new AppUserError(
          `Pet *${petLabel}* kamu sudah mencapai level maksimal (Lv. ${String(MAX_PET_LEVEL)})!`,
        );
      }

      const maxIterations = useAll
        ? Math.min(ownedSupply, MAX_PET_CARE_BATCH)
        : requestedQuantity;

      let newLevel = currentPet.level;
      let newExp = currentPet.exp;
      let newHunger = currentPet.hunger;
      let expGained = 0;
      let usedCount = 0;
      let stoppedAtMax = false;

      const berkahPetActive = isFlashWeatherActive(groupJid, "berkah_pet");
      const petExpMultiplier = berkahPetActive ? 1.3 : 1;

      if (mode === "feed") {
        if (useAll && newLevel >= MAX_PET_LEVEL && newHunger >= 100) {
          throw new AppUserError(
            `Pet *${petLabel}* sudah kenyang 100% dan level maksimal (Lv. ${String(MAX_PET_LEVEL)})!`,
          );
        }
        for (let i = 0; i < maxIterations; i += 1) {
          if (useAll && newLevel >= MAX_PET_LEVEL && newHunger >= 100) {
            stoppedAtMax = true;
            break;
          }
          usedCount += 1;
          newHunger = Math.min(100, newHunger + 40);
          if (newLevel < MAX_PET_LEVEL) {
            const gain = Math.round(60 * petExpMultiplier);
            expGained += gain;
            const res = applyPetExpGain(newLevel, newExp, gain, MAX_PET_LEVEL);
            newLevel = res.level;
            newExp = res.exp;
            if (newLevel >= MAX_PET_LEVEL && newHunger >= 100 && i < maxIterations - 1) {
              stoppedAtMax = true;
              break;
            }
          }
        }
      } else {
        for (let i = 0; i < maxIterations; i += 1) {
          if (newLevel >= MAX_PET_LEVEL) {
            stoppedAtMax = true;
            break;
          }
          usedCount += 1;
          newHunger = 100;
          const baseBottleExp = getRamuanExpPerBottle(newLevel);
          if (baseBottleExp === null) {
            newLevel = Math.min(MAX_PET_LEVEL, newLevel + 1);
          } else {
            const perBottleExp = Math.round(baseBottleExp * petExpMultiplier);
            expGained += perBottleExp;
            const res = applyPetExpGain(newLevel, newExp, perBottleExp, MAX_PET_LEVEL);
            newLevel = res.level;
            newExp = res.exp;
          }
          if (newLevel >= MAX_PET_LEVEL && i < maxIterations - 1) {
            stoppedAtMax = true;
            break;
          }
        }
      }

      const nextState = withPetState(withItemDelta(state, supplyKey, -usedCount), pet, {
        level: newLevel,
        exp: newExp,
        hunger: newHunger,
        stage,
      });

      const playerXpGain =
        usedCount <= 1
          ? mode === "ramuan"
            ? 80
            : 30
          : Math.min(2_500, usedCount * (mode === "ramuan" ? 40 : 15));

      await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          experience: { increment: playerXpGain },
          rpgState: serializeRpgState(nextState),
        },
      });

      const nextEvo = getNextPetEvolutionSpec(pet, stage);
      const readyEvoName = nextEvo && newLevel >= nextEvo.minPetLevel ? nextEvo.name : null;

      return {
        mode,
        pet,
        petLabel,
        stage,
        oldLevel: currentPet.level,
        newLevel,
        exp: newExp,
        expGained,
        neededExp: newLevel >= MAX_PET_LEVEL ? 0 : getPetExpToNextLevel(newLevel),
        hunger: newHunger,
        usedCount,
        requestedCount: useAll ? maxIterations : requestedQuantity,
        stoppedAtMax,
        remainingSupply: nextState.items[supplyKey] ?? 0,
        readyEvoName,
      };
    });
  }

  async getSoloBossOverview(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<SoloBossOverviewResult> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);
    const nowMs = now.getTime();
    const swordLv = state.tools.sword.level;
    const armorLv = state.tools.armor.level;
    const playerPower = calculatePlayerCombatPower(profile.level, state, undefined, nowMs);

    const bosses: SoloBossOverviewEntry[] = [];
    for (const petId of PET_TYPES) {
      const spec = BOSS_FIGHT_SPECS[petId];
      const cooldownKey = getBossCooldownKey(petId);
      const cooldownMs = INFINITE_RPG_COOLDOWNS_MS[cooldownKey] ?? 60 * 60 * 1000;
      bosses.push({
        id: petId,
        command: `.fight${petId}`,
        bossName: spec.bossName,
        tierLabel: "Pet Boss",
        powerRange: `${String(spec.powerMin)} - ${String(spec.powerMax)}`,
        minGearLevel: null,
        cooldownLabel: "1 jam",
        remainingMs: getRemainingCooldownMs(state, cooldownKey, cooldownMs, nowMs),
        eligible: true,
      });
    }
    for (const endgameId of SOLO_ENDGAME_BOSS_IDS) {
      const spec = SOLO_ENDGAME_BOSS_SPECS[endgameId];
      const cooldownMs = INFINITE_RPG_COOLDOWNS_MS[spec.cooldownKey] ?? 2 * 60 * 60 * 1000;
      const hours = Math.round(cooldownMs / (60 * 60 * 1000));
      bosses.push({
        id: endgameId,
        command: spec.command,
        bossName: spec.bossName,
        tierLabel: `Endgame Tier ${String(spec.tier)}`,
        powerRange: `${String(spec.powerMin)} - ${String(spec.powerMax)}`,
        minGearLevel: spec.minGearLevel,
        cooldownLabel: `${String(hours)} jam`,
        remainingMs: getRemainingCooldownMs(state, spec.cooldownKey, cooldownMs, nowMs),
        eligible: swordLv >= spec.minGearLevel && armorLv >= spec.minGearLevel,
      });
    }

    return {
      playerPower,
      swordLevel: swordLv,
      armorLevel: armorLv,
      bosses,
    };
  }

  async fightBoss(
    groupJid: string,
    userJid: string,
    rawBossId: string,
    now: Date = new Date(),
  ): Promise<BossFightResult> {
    const bossId = normalizeBossFightId(rawBossId);
    if (!bossId) {
      throw new AppUserError(
        "Boss tidak ditemukan! Ketik *.fight* untuk melihat daftar semua solo boss.",
      );
    }

    const isEndgame = isSoloEndgameBossId(bossId);
    const petSpec = !isEndgame ? BOSS_FIGHT_SPECS[bossId] : null;
    const endgameSpec = isEndgame ? SOLO_ENDGAME_BOSS_SPECS[bossId] : null;
    const baseSpec = endgameSpec ?? petSpec;
    if (!baseSpec) {
      throw new AppUserError("Konfigurasi boss tidak ditemukan.");
    }
    const bossTitle = baseSpec.bossName;
    const cooldownKey = endgameSpec ? endgameSpec.cooldownKey : getBossCooldownKey(bossId);
    const cooldownMs = INFINITE_RPG_COOLDOWNS_MS[cooldownKey] ?? 60 * 60 * 1000;
    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);

      const jailRem = getRemainingJailMs(state, nowMs);
      if (jailRem > 0) {
        throw new AppUserError(
          `Kamu sedang ditahan di penjara (*${formatRemainingDuration(jailRem)}* lagi)! Tidak bisa menantang boss sebelum bebas atau ketik *.tebuspenjara*.`,
        );
      }

      const ugdRem = getRemainingUgdMs(state, nowMs);
      if (ugdRem > 0) {
        throw new AppUserError(
          `Kamu sedang dirawat di UGD! Tunggu *${formatRemainingDuration(ugdRem)}* lagi.`,
        );
      }

      if (state.hp < MIN_HP_FOR_COMBAT) {
        throw new AppUserError(
          `HP kamu terlalu kritis (${String(state.hp)}/100)! Pakai *.heal* dulu sebelum melawan ${bossTitle}.`,
        );
      }

      if (
        endgameSpec &&
        (state.tools.sword.level < endgameSpec.minGearLevel ||
          state.tools.armor.level < endgameSpec.minGearLevel)
      ) {
        throw new AppUserError(
          `Untuk menantang *${endgameSpec.bossName}*, Sword & Armor harus minimal *Lv.${String(endgameSpec.minGearLevel)}*!\n(Saat ini: Sword Lv.${String(state.tools.sword.level)}, Armor Lv.${String(state.tools.armor.level)})`,
        );
      }

      const cdRem = getRemainingCooldownMs(state, cooldownKey, cooldownMs, nowMs);
      if (cdRem > 0) {
        throw new AppUserError(
          `Tenagamu masih pulih dari pertarungan *${bossTitle}*! Bisa menantang lagi dalam *${formatRemainingDuration(cdRem)}*.`,
        );
      }

      const matchingPet: PetType | undefined = !isEndgame ? bossId : undefined;
      const rawPlayerPower = calculatePlayerCombatPower(profile.level, state, matchingPet, nowMs);
      const swordActive = state.tools.sword.level > 0 && state.tools.sword.durability > 0;
      const armorActive = state.tools.armor.level > 0 && state.tools.armor.durability > 0;
      const swordEnchant = swordActive ? state.tools.sword.enchant : null;
      const armorEnchant = armorActive ? state.tools.armor.enchant : null;
      const bossSlayerPct =
        swordEnchant?.id === "boss_slayer" ? ENCHANT_BOSS_SLAYER_PCT[swordEnchant.tier] : 0;
      const thornsBossPct =
        armorEnchant?.id === "thorns" ? ENCHANT_THORNS_BOSS_DMG_PCT[armorEnchant.tier] : 0;
      const executionerChance =
        swordEnchant?.id === "executioner" ? ENCHANT_EXECUTIONER_CRIT[swordEnchant.tier] : 0;
      const executionerCrit = executionerChance > 0 && this.random.chance(executionerChance);
      const enchantPowerMult =
        (1 + (bossSlayerPct + thornsBossPct) / 100) * (executionerCrit ? 1.2 : 1);
      const boostedPower = Math.round(rawPlayerPower * enchantPowerMult);
      const playerPower = boostedPower + this.random.intBetween(5, 25);

      const autoWinCriteria = petSpec?.autoWin ?? null;
      const autoWin =
        autoWinCriteria !== null &&
        state.tools.sword.level >= autoWinCriteria.minSwordLv &&
        state.tools.sword.durability > 0 &&
        state.tools.armor.level >= autoWinCriteria.minArmorLv &&
        state.tools.armor.durability > 0 &&
        rawPlayerPower >= autoWinCriteria.minPower;

      let bossName = bossTitle;
      let evolved = false;
      let evolvedFrom: string | null = null;
      let bossPower = this.random.intBetween(baseSpec.powerMin, baseSpec.powerMax);

      if (autoWin) {
        bossPower = Math.min(playerPower - 1, bossPower);
      } else if (
        petSpec?.evolvePhase &&
        playerPower >= petSpec.evolvePhase.minTriggerPower &&
        this.random.chance(petSpec.evolvePhase.chance)
      ) {
        evolved = true;
        evolvedFrom = petSpec.bossName;
        bossName = petSpec.evolvePhase.evolvedName;
        bossPower = this.random.intBetween(
          petSpec.evolvePhase.evolvedPowerMin,
          petSpec.evolvePhase.evolvedPowerMax,
        );
      }

      // Konsisten mutlak: pemenang selalu punya power >= lawannya
      const won = autoWonOrCompare(autoWin, playerPower, bossPower);

      const featured = getFeaturedPet(state);
      const griffinMitPct =
        featured?.id === "griffin" && featured.stage > 0
          ? PET_GRIFFIN_BOSS_MIT_PCT[featured.stage]
          : 0;
      const phonixMitPct =
        featured?.id === "phonix" && featured.stage > 0
          ? PET_PHONIX_BOSS_MIT_PCT[featured.stage]
          : 0;
      const petHpFactor = Math.max(0.55, 1 - (griffinMitPct + phonixMitPct) / 100);

      const rawDamage =
        (won ? baseSpec.hpDamageOnWin : baseSpec.hpDamageOnLose + (evolved ? 8 : 0)) +
        this.random.intBetween(0, 6);
      const hpLost = computeBossHpDamage(
        rawDamage,
        state,
        autoWin ? 8 : won ? 12 : 24,
        petHpFactor,
      );
      const rawHpAfter = Math.max(0, state.hp - hpLost);
      const fatalGuard = resolveFatalHpSurvival(rawHpAfter, won, state, (c) =>
        this.random.chance(c),
      );
      const vampiricHealed =
        won && fatalGuard.hpAfter > 0 && swordEnchant?.id === "vampiric"
          ? ENCHANT_VAMPIRIC_HEAL[swordEnchant.tier]
          : 0;
      const hpAfter =
        vampiricHealed > 0
          ? Math.min(MAX_PLAYER_HP, fatalGuard.hpAfter + vampiricHealed)
          : fatalGuard.hpAfter;

      const maxCombatLv = Math.max(
        swordActive ? state.tools.sword.level : 0,
        armorActive ? state.tools.armor.level : 0,
      );
      const wearDelta = computeGearDurabilityWear(
        maxCombatLv,
        4,
        featured,
        this.random.chance(0.35),
      );
      let nextState = withUpdatedCooldown(withHp(state, hpAfter), cooldownKey, nowMs);
      nextState = withToolsDurabilityDelta(nextState, { sword: wearDelta, armor: wearDelta });

      const curBossPet = !isEndgame ? state.pets[bossId] : null;
      const petDisplayName =
        !isEndgame && curBossPet ? getPetDisplayName(bossId, curBossPet.stage) : "";

      if (!won) {
        const loseXp = endgameSpec ? 100 : 35;
        await tx.groupMemberProfile.update({
          where: { id: profile.id },
          data: {
            experience: { increment: loseXp },
            rpgState: serializeRpgState(nextState),
          },
        });

        return {
          bossId,
          bossName,
          tierLabel: endgameSpec ? `Tier ${String(endgameSpec.tier)}` : undefined,
          evolved,
          evolvedFrom,
          autoWon: false,
          won: false,
          playerPower,
          bossPower,
          hpLost,
          hpAfter,
          moneyGained: 0n,
          xpGained: loseXp,
          crateGained: null,
          petDropped: false,
          petNewLevel: curBossPet?.level ?? 0,
          petDisplayName,
          perkNote: null,
          currentMoney: profile.moneyBalance,
          swordDurabilityAfter: nextState.tools.sword.durability,
          armorDurabilityAfter: nextState.tools.armor.durability,
          vampiricHealed: 0,
          enchantNote: fatalGuard.survivalNote,
        };
      }

      const kyubiMoneyBonusPct =
        featured?.id === "kyubi" && featured.stage > 0
          ? PET_KYUBI_BOSS_MONEY_PCT[featured.stage]
          : 0;
      const kucingLuckBonus =
        featured?.id === "kucing" && featured.stage > 0
          ? PET_KUCING_BOSS_DROP_BONUS[featured.stage]
          : 0;
      const phonixXpBonusPct =
        featured?.id === "phonix" && featured.stage > 0
          ? PET_PHONIX_BOSS_XP_PCT[featured.stage]
          : 0;

      const evolvedMoneyPct = evolved ? 50 : 0;
      const execMoneyPct = executionerCrit ? ENCHANT_EXECUTIONER_MONEY_PCT : 0;
      const rawBaseMoney = BigInt(this.random.intBetween(baseSpec.minMoney, baseSpec.maxMoney));
      const moneyBonusPct = kyubiMoneyBonusPct + evolvedMoneyPct + execMoneyPct;
      const moneyWithPerk =
        moneyBonusPct > 0
          ? (rawBaseMoney * BigInt(100 + moneyBonusPct)) / 100n
          : rawBaseMoney;
      const moneyGained = clampMoneyCredit(
        profile.moneyBalance,
        applyPrestigeMoneyBoost(scaleMoneyByLevel(moneyWithPerk, profile.level), state.prestige),
      );

      const dropMult = (executionerCrit ? 2 : 1) * (evolved ? 1.5 : 1);
      let crateGained: CrateType | null = null;
      const materialsGained: Record<string, number> = {};

      if (endgameSpec) {
        const emasQty = this.random.intBetween(endgameSpec.emasMin, endgameSpec.emasMax);
        const berlianQty = this.random.intBetween(endgameSpec.berlianMin, endgameSpec.berlianMax);
        materialsGained.emas = emasQty;
        materialsGained.berlian = berlianQty;
        if (endgameSpec.guaranteedBatutempa) {
          materialsGained.batutempa =
            (materialsGained.batutempa ?? 0) + endgameSpec.guaranteedBatutempa;
        }
        for (const extraDrop of endgameSpec.bonusDrops) {
          const adjChance = Math.min(0.95, extraDrop.chance * (executionerCrit ? 1.35 : 1));
          if (this.random.chance(adjChance)) {
            materialsGained[extraDrop.id] = (materialsGained[extraDrop.id] ?? 0) + 1;
          }
        }

        const primaryChance = Math.min(0.98, endgameSpec.crateDropChance + kucingLuckBonus);
        if (this.random.chance(primaryChance)) {
          crateGained = endgameSpec.crateDrop;
        } else if (endgameSpec.guaranteedCrate && endgameSpec.fallbackCrate) {
          crateGained = endgameSpec.fallbackCrate;
        } else if (
          endgameSpec.fallbackCrate &&
          this.random.chance(Math.min(0.85, 0.35 + kucingLuckBonus))
        ) {
          crateGained = endgameSpec.fallbackCrate;
        }
      } else if (petSpec) {
        const primaryCrateChance = Math.min(
          0.9,
          (petSpec.crateDropChance + kucingLuckBonus) * dropMult,
        );
        if (this.random.chance(primaryCrateChance)) {
          crateGained = petSpec.crateDrop;
        }
      }

      if (crateGained) {
        nextState = withCrateDelta(nextState, crateGained, 1);
      }
      if (Object.keys(materialsGained).length > 0) {
        nextState = withItemsDelta(nextState, materialsGained);
      }

      let petDropped = false;
      let petNewLevel = curBossPet?.level ?? 0;
      if (petSpec && curBossPet) {
        const petDropChance = Math.min(
          0.75,
          (petSpec.petDropChance + kucingLuckBonus) * dropMult,
        );
        if (this.random.chance(petDropChance)) {
          petDropped = true;
          petNewLevel = Math.min(MAX_PET_LEVEL, curBossPet.level + 1);
          nextState = withPetState(nextState, petSpec.id, {
            level: petNewLevel,
            exp: curBossPet.exp,
            hunger: 100,
            stage: curBossPet.stage,
          });
        }
      }

      const bossFrenzyXpMult = isFlashWeatherActive(groupJid, "boss_frenzy", nowMs) ? 1.35 : 1;
      const evolvedXpMult = evolved ? 1.5 : 1;
      const boostedXp =
        phonixXpBonusPct > 0
          ? Math.round((baseSpec.xp * (100 + phonixXpBonusPct) * bossFrenzyXpMult * evolvedXpMult) / 100)
          : Math.round(baseSpec.xp * bossFrenzyXpMult * evolvedXpMult);
      const xpGained = applyPrestigeXpBoost(
        applyGroupXpEvent(groupJid, boostedXp, nowMs),
        state.prestige,
      );

      const perkNotes: string[] = [];
      if (featured && featured.stage > 0) {
        const featName = getPetDisplayName(featured.id, featured.stage);
        perkNotes.push(`${featName} (${PET_SPECIES_PERKS[featured.id].title})`);
      }

      const enchantNotes: string[] = [];
      if (fatalGuard.survivalNote) {
        enchantNotes.push(fatalGuard.survivalNote);
      }
      if (bossSlayerPct > 0) {
        enchantNotes.push(`⚔️ Boss Slayer (+${String(bossSlayerPct)}% ATK)`);
      }
      if (thornsBossPct > 0) {
        enchantNotes.push(`🛡️ Thorns (+${String(thornsBossPct)}% Counter Boss)`);
      }
      if (executionerCrit) {
        enchantNotes.push("⚡ Executioner Crit (+20% ATK, +25% Cuan, 2x Drop)");
      }
      if (vampiricHealed > 0) {
        enchantNotes.push(`🩸 Vampiric (+${String(vampiricHealed)} HP)`);
      }
      if (evolved) {
        enchantNotes.push("⚡ Bonus Evolved Boss (+50% Cuan & Drop)");
      }

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          moneyBalance: { increment: moneyGained },
          totalMoneyEarned: { increment: moneyGained },
          experience: { increment: xpGained },
          rpgState: serializeRpgState(nextState),
        },
      });

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_EARN,
          amount: moneyGained,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `boss_${bossId}`,
        },
        tx,
      );

      return {
        bossId,
        bossName,
        tierLabel: endgameSpec ? `Tier ${String(endgameSpec.tier)}` : undefined,
        evolved,
        evolvedFrom,
        autoWon: autoWin,
        won: true,
        playerPower,
        bossPower,
        hpLost,
        hpAfter,
        moneyGained,
        xpGained,
        crateGained,
        ...(Object.keys(materialsGained).length > 0 ? { materialsGained } : {}),
        petDropped,
        petNewLevel,
        petDisplayName,
        perkNote: perkNotes.length > 0 ? perkNotes.join(", ") : null,
        currentMoney: updated.moneyBalance,
        swordDurabilityAfter: nextState.tools.sword.durability,
        armorDurabilityAfter: nextState.tools.armor.durability,
        vampiricHealed,
        enchantNote: enchantNotes.length > 0 ? enchantNotes.join(" | ") : null,
      };
    });
  }
}

function autoWonOrCompare(autoWin: boolean, playerPower: number, bossPower: number): boolean {
  if (autoWin) return true;
  return playerPower >= bossPower;
}

export const rpgInfiniteService = new RpgInfiniteService();
