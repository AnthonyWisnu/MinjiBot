import type {
  BountyActivityState,
  DailyAuctionState,
  DailyGiftOut,
  DailyTradeUsage,
} from "../economy/p2pDailyUsage";
import type {
  DailyTransferInState,
  DailyTransferOutState,
  TransferPairUsage,
} from "../economy/p2pTransferPolicy";
import type { ProfileThemeId } from "../../member/profileThemes";
import type { SeasonProfileState } from "../../member/season/seasonProfileState";

export type {
  BountyActivityState,
  DailyAuctionState,
  DailyGiftOut,
  DailyTradeUsage,
  DailyTransferInState,
  DailyTransferOutState,
  TransferPairUsage,
};

export type CrateType = "common" | "uncommon" | "mythic" | "legendary";

export type ToolType = "sword" | "armor" | "pickaxe" | "fishingrod";

export type PetType = "kucing" | "kyubi" | "centaur" | "griffin" | "naga" | "phonix";

export type SoloEndgameBossId =
  | "titan"
  | "monarch"
  | "overlord"
  | "chrono_warden"
  | "celestial_sovereign";

export type BossFightId = PetType | SoloEndgameBossId;

export type PetEvolutionStage = 0 | 1 | 2 | 3 | 4 | 5;

export type ToolEnchantTier = "rare" | "epic" | "mythic" | "divine";

export type ToolEnchantId =
  | "vampiric"
  | "boss_slayer"
  | "executioner"
  | "chrono_edge"
  | "soul_breaker"
  | "thorns"
  | "fortress"
  | "sturdy"
  | "phoenix_ward"
  | "aegis_sultan"
  | "vein_seeker"
  | "midas_touch"
  | "treasure_catch"
  | "abundant_harvest"
  | "alchemist_tide";

export interface ToolEnchantState {
  id: ToolEnchantId;
  tier: ToolEnchantTier;
}

export interface PetExpeditionState {
  pet: PetType;
  zoneId: string;
  startedAt: number;
  endsAt: number;
}

export interface ToolState {
  level: number;
  durability: number;
  enchant?: ToolEnchantState | null;
}

export interface PetState {
  level: number;
  exp: number;
  hunger: number;
  stage?: PetEvolutionStage;
}

export interface DailyQuestProgressState {
  dateKey: string;
  claimedIds: string[];
}

export interface DepositoState {
  principal: string;
  depositedAt: number;
  ratePercent: number;
}

export interface StockLotState {
  qty: number;
  qtyMicro?: string;
  costBasisIdr?: string;
  boughtAtMs: number;
  boughtActiveMs: number;
  divCursorMs?: number;
  price: string;
}

export interface StockHoldingState {
  lots: number;
  avgPrice: string;
  boughtAt?: number;
  batches?: StockLotState[];
}

export interface CryptoHoldingMeta {
  boughtAt: number;
  microUnits?: string;
  avgPrice?: string;
  batches?: StockLotState[];
}

export interface DailyGameRewards {
  dateKey: string;
  wins: number;
  lastRewardAt: number;
  roundIds: string[];
  deniedRoundIds: string[];
  roundTotals: { id: string; points: number; xp: number; money: number }[];
  consolationDateKey?: string;
  consolationXp?: number;
}

export interface DailyCasinoXp {
  dateKey: string;
  amount: number;
}

export interface CareerState {
  jobId: string;
  level: number;
  shiftsDone: number;
}

export interface StartupState {
  name: string;
  level: number;
  employees: number;
  lastDividendAt: number;
}

export interface LoanState {
  principal: string;
  interest: string;
  borrowedAt: number;
  dueAt: number;
  lateFeeDaysSettled?: number;
}

export type InsuranceKey = "brankas" | "bpjs" | "pengacara";

export type SkillKey = "str" | "agi" | "luk" | "int" | "cha";

export type BuffKey = "jamukuat" | "jimatcuan" | "ramuanxp" | "perisaibaja";

export interface FarmPlotState {
  cropId: string;
  plantedAt: number;
  readyAt: number;
  watered: boolean;
}

export interface FarmState {
  plots: FarmPlotState[];
  harvest: Record<string, number>;
}

export type NpcPartnerRelation = "pacar" | "istri" | "suami" | "pasangan";

export type NpcCharacterKind = "anime" | "game";

export type NpcCharacterGender = "female" | "male" | "other";

export interface NpcPartnerEntry {
  characterKey: string;
  name: string;
  sourceTitle: string;
  kind: NpcCharacterKind;
  gender: NpcCharacterGender;
  relation: NpcPartnerRelation;
  affectionLevel: number;
  affectionExp: number;
  startedAt: number;
  marriedAt: number;
  lastDateAt: number;
  imageUrl: string | null;
}

export interface PendingNpcTicket {
  characterKey: string;
  name: string;
  sourceTitle: string;
  kind: NpcCharacterKind;
  gender: NpcCharacterGender;
  score: number;
  rolledAt: number;
  expiresAt: number;
  imageUrl: string | null;
}

export interface NpcRomanceState {
  maxSlots: number;
  primaryKey: string | null;
  partners: NpcPartnerEntry[];
  pendingTicket: PendingNpcTicket | null;
}

export interface DailyShopCrateBuyState {
  dateKey: string;
  count: number;
}

export interface DailyShopRareBuyState {
  dateKey: string;
  berlian: number;
  batutempa: number;
}

export interface FoodBuffState {
  id: string;
  label: string;
  expiresAt: number;
  atkPct: number;
  defPct: number;
  xpPct: number;
}

export interface PetArenaPairUsage {
  dateKey: string;
  count: number;
  betTotal: string;
  lastAt: number;
}

export interface PetArenaHistoryState {
  dateKey: string;
  totalLoss: string;
  pairs: Record<string, PetArenaPairUsage>;
}

export interface DailyActivityState {
  dateKey: string;
  jobCount: number;
  adventureCount: number;
  shiftCount: number;
  alchemyXp: number;
  petCareXp: number;
  worldBossHits: number;
  paidSinkXp: number;
  farmXp: number;
  cookXp?: number;
  giveawayReceived: string;
}

export const MAX_NPC_PARTNER_SLOTS = 4;

export interface MemberRpgState extends SeasonProfileState {
  dailyGameRewards: DailyGameRewards;
  dailyCasinoXp: DailyCasinoXp;
  cooldowns: Record<string, number>;
  jailedUntil: number;
  ugdUntil: number;
  crypto: Record<string, number>;
  cryptoMeta: Record<string, CryptoHoldingMeta>;
  hp: number;
  items: Record<string, number>;
  crates: Record<CrateType, number>;
  tools: Record<ToolType, ToolState>;
  pets: Record<PetType, PetState>;
  activePetId: PetType | null;
  enchantDivinePity: number;
  customTitle: string | null;
  spouseJid: string | null;
  marriedAt: number;
  dowryAmount: string;
  dailyQuest: DailyQuestProgressState;
  achievements: string[];
  properties: Record<string, number>;
  lastPropertyHarvestAt: number;
  lastStockDividendAt: number;
  lastSalaryDateKey: string;
  deposito: DepositoState | null;
  stocks: Record<string, StockHoldingState>;
  cards: Record<string, number>;
  career: CareerState | null;
  startup: StartupState | null;
  loan: LoanState | null;
  insurances: Record<InsuranceKey, number>;
  prestige: number;
  totalDonated: string;
  skills: Record<SkillKey, number>;
  farm: FarmState;
  buffs: Record<BuffKey, number>;
  bossDamageTotal: number;
  bossKills: number;
  bossMvpCount: number;
  petExpedition: PetExpeditionState | null;
  profileTheme: ProfileThemeId;
  ownedThemes: ProfileThemeId[];
  dailyShopCrateBuy: DailyShopCrateBuyState;
  dailyShopRareBuy: DailyShopRareBuyState;
  dailyTransferOut: DailyTransferOutState;
  dailyTransferIn: DailyTransferInState;
  dailyActivity: DailyActivityState;
  activeFoodBuff: FoodBuffState | null;
  dailyGiftOut: DailyGiftOut;
  dailyGiftIn: DailyGiftOut;
  dailyTradeOut: DailyTradeUsage;
  dailyTradeIn: DailyTradeUsage;
  dailyAuction: DailyAuctionState;
  bountyActivity: BountyActivityState;
  autoWealthTaxDay: string;
  pendingWealthTax: string;
  npcRomance: NpcRomanceState;
  petArenaHistory: PetArenaHistoryState;
}
