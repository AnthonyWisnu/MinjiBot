import {
  parseBountyActivity,
  parseDailyAuctionState,
  parseDailyGiftOut,
  parseDailyTradeUsage,
} from "../economy/p2pDailyUsage";
import { parseDailyTransferIn, parseDailyTransferOut } from "../economy/p2pTransferPolicy";
import { parseDailyGameRewards } from "../../game/rewards/dailyGameRewards";
import { parseDailyCasinoXp } from "../../game/casino/casinoXp.policy";
import { createEmptyPetArenaHistory } from "../arena/petArenaHistory.parser";
import type {
  CrateType,
  ToolType,
  PetType,
  ToolState,
  PetState,
  MemberRpgState,
} from "./rpgState.types";
import { MAX_PLAYER_HP } from "./rpgState.gear";
import { parseSeasonProfileState } from "../../member/season/seasonProfileState";

export function createEmptyCrates(): Record<CrateType, number> {
  return { common: 0, uncommon: 0, mythic: 0, legendary: 0 };
}

export function createEmptyTools(): Record<ToolType, ToolState> {
  return {
    sword: { level: 0, durability: 0 },
    armor: { level: 0, durability: 0 },
    pickaxe: { level: 0, durability: 0 },
    fishingrod: { level: 0, durability: 0 },
  };
}

export function createEmptyPets(): Record<PetType, PetState> {
  return {
    kucing: { level: 0, exp: 0, hunger: 100, stage: 0 },
    kyubi: { level: 0, exp: 0, hunger: 100, stage: 0 },
    centaur: { level: 0, exp: 0, hunger: 100, stage: 0 },
    griffin: { level: 0, exp: 0, hunger: 100, stage: 0 },
    naga: { level: 0, exp: 0, hunger: 100, stage: 0 },
    phonix: { level: 0, exp: 0, hunger: 100, stage: 0 },
  };
}

export function createDefaultRpgState(): MemberRpgState {
  return {
    ...parseSeasonProfileState(),
    dailyGameRewards: parseDailyGameRewards(),
    dailyCasinoXp: parseDailyCasinoXp(),
    cooldowns: {},
    jailedUntil: 0,
    ugdUntil: 0,
    crypto: {},
    cryptoMeta: {},
    hp: MAX_PLAYER_HP,
    items: {},
    crates: createEmptyCrates(),
    tools: createEmptyTools(),
    pets: createEmptyPets(),
    activePetId: null,
    enchantDivinePity: 0,
    customTitle: null,
    spouseJid: null,
    marriedAt: 0,
    dowryAmount: "0",
    dailyQuest: { dateKey: "", claimedIds: [] },
    achievements: [],
    properties: {},
    lastPropertyHarvestAt: 0,
    lastStockDividendAt: 0,
    lastSalaryDateKey: "",
    deposito: null,
    stocks: {},
    cards: {},
    career: null,
    startup: null,
    loan: null,
    insurances: { brankas: 0, bpjs: 0, pengacara: 0 },
    prestige: 0,
    totalDonated: "0",
    skills: { str: 0, agi: 0, luk: 0, int: 0, cha: 0 },
    farm: { plots: [], harvest: {} },
    buffs: { jamukuat: 0, jimatcuan: 0, ramuanxp: 0, perisaibaja: 0 },
    bossDamageTotal: 0,
    bossKills: 0,
    bossMvpCount: 0,
    petExpedition: null,
    profileTheme: "midnight",
    ownedThemes: ["midnight"],
    dailyShopCrateBuy: { dateKey: "", count: 0 },
    dailyShopRareBuy: { dateKey: "", berlian: 0, batutempa: 0 },
    dailyTransferOut: parseDailyTransferOut(),
    dailyTransferIn: parseDailyTransferIn(),
    dailyActivity: {
      dateKey: "",
      jobCount: 0,
      adventureCount: 0,
      shiftCount: 0,
      alchemyXp: 0,
      petCareXp: 0,
      worldBossHits: 0,
      paidSinkXp: 0,
      farmXp: 0,
      cookXp: 0,
      giveawayReceived: "0",
    },
    activeFoodBuff: null,
    dailyGiftOut: parseDailyGiftOut(),
    dailyGiftIn: parseDailyGiftOut(),
    dailyTradeOut: parseDailyTradeUsage(),
    dailyTradeIn: parseDailyTradeUsage(),
    dailyAuction: parseDailyAuctionState(),
    bountyActivity: parseBountyActivity(),
    autoWealthTaxDay: "",
    pendingWealthTax: "0",
    npcRomance: {
      maxSlots: 1,
      primaryKey: null,
      partners: [],
      pendingTicket: null,
    },
    petArenaHistory: createEmptyPetArenaHistory(),
  };
}
