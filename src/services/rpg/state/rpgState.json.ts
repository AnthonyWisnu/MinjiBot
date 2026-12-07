import {
  hasBountyActivityData,
  hasDailyAuctionStateData,
  hasDailyTradeUsage,
  parseBountyActivity,
  parseDailyAuctionState,
  parseDailyGiftOut,
  parseDailyTradeUsage,
} from "../economy/p2pDailyUsage";
import {
  parseDailyTransferIn,
  parseDailyTransferOut,
  serializeDailyTransferOut,
} from "../economy/p2pTransferPolicy";
import { parseDailyGameRewards } from "../../game/rewards/dailyGameRewards";
import { parseDailyCasinoXp } from "../../game/casino/casinoXp.policy";
import type { Prisma } from "@prisma/client";
import type { ToolState, MemberRpgState } from "./rpgState.types";
import { clampPetStage } from "./rpgState.gear";
import { createDefaultRpgState } from "./rpgState.defaults";
import { parseSeasonProfileState } from "../../member/season/seasonProfileState";
import { readRpgInventory } from "./rpgState.readInventory";
import { readRpgEconomy } from "./rpgState.readEconomy";
import { readRpgProgression } from "./rpgState.readProgression";
import { readRpgNpcRomance } from "./rpgState.readNpcRomance";
import { hasPetArenaHistoryData, parsePetArenaHistory } from "../arena/petArenaHistory.parser";

export function parseRpgState(raw: unknown): MemberRpgState {
  const defaults = createDefaultRpgState();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return defaults;

  const obj = raw as Record<string, unknown>;
  return {
    ...readRpgInventory(obj),
    ...readRpgEconomy(obj),
    ...readRpgProgression(obj),
    ...readRpgNpcRomance(obj),
    ...parseSeasonProfileState(obj),
    dailyTransferOut: parseDailyTransferOut(obj.dailyTransferOut),
    dailyTransferIn: parseDailyTransferIn(obj.dailyTransferIn),
    dailyGiftOut: parseDailyGiftOut(obj.dailyGiftOut),
    dailyGiftIn: parseDailyGiftOut(obj.dailyGiftIn),
    dailyTradeOut: parseDailyTradeUsage(obj.dailyTradeOut),
    dailyTradeIn: parseDailyTradeUsage(obj.dailyTradeIn),
    dailyAuction: parseDailyAuctionState(obj.dailyAuction),
    bountyActivity: parseBountyActivity(obj.bountyActivity),
    dailyGameRewards: parseDailyGameRewards(obj.dailyGameRewards),
    dailyCasinoXp: parseDailyCasinoXp(obj.dailyCasinoXp),
    petArenaHistory: parsePetArenaHistory(obj.petArenaHistory),
  };
}

function serializeToolState(tool: ToolState): Prisma.JsonObject {
  return {
    level: tool.level,
    durability: tool.durability,
    ...(tool.enchant ? { enchant: { id: tool.enchant.id, tier: tool.enchant.tier } } : {}),
  };
}

export function serializeRpgState(state: MemberRpgState): Prisma.JsonObject {
  const serializedStocks: Record<string, Prisma.JsonObject> = {};
  for (const [ticker, holding] of Object.entries(state.stocks)) {
    serializedStocks[ticker] = {
      lots: holding.lots,
      avgPrice: holding.avgPrice,
      ...(holding.boughtAt && holding.boughtAt > 0 ? { boughtAt: holding.boughtAt } : {}),
      ...(holding.batches ? { batches: holding.batches.map((batch) => ({ ...batch })) } : {}),
    };
  }

  const serializedCryptoMeta: Record<string, Prisma.JsonObject> = {};
  for (const [sym, meta] of Object.entries(state.cryptoMeta)) {
    const hasMicro = meta.microUnits && /^\d+$/.test(meta.microUnits) && meta.microUnits !== "0";
    if (((state.crypto[sym] ?? 0) > 0 || hasMicro) && meta.boughtAt > 0) {
      serializedCryptoMeta[sym] = {
        boughtAt: meta.boughtAt,
        ...(meta.microUnits ? { microUnits: meta.microUnits } : {}),
        ...(meta.avgPrice ? { avgPrice: meta.avgPrice } : {}),
        ...(meta.batches ? { batches: meta.batches.map((batch) => ({ ...batch })) } : {}),
      };
    }
  }

  return {
    dailyGameRewards: {
      ...state.dailyGameRewards,
      roundTotals: state.dailyGameRewards.roundTotals.map((entry) => ({ ...entry })),
    },
    dailyCasinoXp: { ...state.dailyCasinoXp },
    cooldowns: state.cooldowns,
    jailedUntil: state.jailedUntil,
    ugdUntil: state.ugdUntil,
    crypto: state.crypto,
    cryptoMeta: serializedCryptoMeta,
    hp: state.hp,
    items: state.items,
    crates: state.crates,
    tools: {
      sword: serializeToolState(state.tools.sword),
      armor: serializeToolState(state.tools.armor),
      pickaxe: serializeToolState(state.tools.pickaxe),
      fishingrod: serializeToolState(state.tools.fishingrod),
    },
    pets: {
      kucing: { ...state.pets.kucing, stage: clampPetStage(state.pets.kucing.stage) },
      kyubi: { ...state.pets.kyubi, stage: clampPetStage(state.pets.kyubi.stage) },
      centaur: { ...state.pets.centaur, stage: clampPetStage(state.pets.centaur.stage) },
      griffin: { ...state.pets.griffin, stage: clampPetStage(state.pets.griffin.stage) },
      naga: { ...state.pets.naga, stage: clampPetStage(state.pets.naga.stage) },
      phonix: { ...state.pets.phonix, stage: clampPetStage(state.pets.phonix.stage) },
    },
    ...(state.activePetId ? { activePetId: state.activePetId } : {}),
    ...(state.enchantDivinePity > 0 ? { enchantDivinePity: state.enchantDivinePity } : {}),
    customTitle: state.customTitle,
    spouseJid: state.spouseJid,
    marriedAt: state.marriedAt,
    dowryAmount: state.dowryAmount,
    dailyQuest: {
      dateKey: state.dailyQuest.dateKey,
      claimedIds: [...state.dailyQuest.claimedIds],
    },
    achievements: [...state.achievements],
    properties: { ...state.properties },
    lastPropertyHarvestAt: state.lastPropertyHarvestAt,
    lastStockDividendAt: state.lastStockDividendAt,
    lastSalaryDateKey: state.lastSalaryDateKey,
    deposito: state.deposito ? { ...state.deposito } : null,
    stocks: serializedStocks,
    cards: { ...state.cards },
    career: state.career ? { ...state.career } : null,
    startup: state.startup ? { ...state.startup } : null,
    loan: state.loan ? { ...state.loan } : null,
    insurances: { ...state.insurances },
    prestige: state.prestige,
    legacyStars: state.legacyStars,
    permanentAlbum: { ...state.permanentAlbum },
    seasonBadges: state.seasonBadges.map((badge) => ({ ...badge })),
    totalDonated: state.totalDonated,
    skills: { ...state.skills },
    farm: {
      plots: state.farm.plots.map((p) => ({ ...p })),
      harvest: { ...state.farm.harvest },
    },
    buffs: { ...state.buffs },
    bossDamageTotal: state.bossDamageTotal,
    bossKills: state.bossKills,
    bossMvpCount: state.bossMvpCount,
    petExpedition: state.petExpedition ? { ...state.petExpedition } : null,
    profileTheme: state.profileTheme,
    ownedThemes: [...state.ownedThemes],
    dailyShopCrateBuy: { ...state.dailyShopCrateBuy },
    dailyShopRareBuy: { ...state.dailyShopRareBuy },
    dailyTransferOut: serializeDailyTransferOut(state.dailyTransferOut),
    ...(state.dailyTransferIn.dateKey || state.dailyTransferIn.amount !== "0"
      ? {
          dailyTransferIn: {
            dateKey: state.dailyTransferIn.dateKey,
            amount: state.dailyTransferIn.amount,
            ...(state.dailyTransferIn.windowStartAt && state.dailyTransferIn.windowStartAt > 0
              ? { windowStartAt: state.dailyTransferIn.windowStartAt }
              : {}),
          },
        }
      : {}),
    dailyActivity: { ...state.dailyActivity },
    ...(state.activeFoodBuff ? { activeFoodBuff: { ...state.activeFoodBuff } } : {}),
    dailyGiftOut: { ...state.dailyGiftOut },
    ...(state.dailyGiftIn.points > 0 || state.dailyGiftIn.limits > 0
      ? { dailyGiftIn: { ...state.dailyGiftIn } }
      : {}),
    ...(hasDailyTradeUsage(state.dailyTradeOut)
      ? { dailyTradeOut: { ...state.dailyTradeOut } }
      : {}),
    ...(hasDailyTradeUsage(state.dailyTradeIn) ? { dailyTradeIn: { ...state.dailyTradeIn } } : {}),
    ...(hasDailyAuctionStateData(state.dailyAuction)
      ? {
          dailyAuction: {
            dateKey: state.dailyAuction.dateKey,
            receivedAmount: state.dailyAuction.receivedAmount,
            ...(state.dailyAuction.windowStartAt && state.dailyAuction.windowStartAt > 0
              ? { windowStartAt: state.dailyAuction.windowStartAt }
              : {}),
            ...(state.dailyAuction.settledWithSellerAt
              ? { settledWithSellerAt: { ...state.dailyAuction.settledWithSellerAt } }
              : {}),
          },
        }
      : {}),
    ...(hasBountyActivityData(state.bountyActivity)
      ? {
          bountyActivity: {
            postAmount: state.bountyActivity.postAmount,
            ...(state.bountyActivity.postDateKey
              ? { postDateKey: state.bountyActivity.postDateKey }
              : {}),
            ...(state.bountyActivity.postWindowStartAt && state.bountyActivity.postWindowStartAt > 0
              ? { postWindowStartAt: state.bountyActivity.postWindowStartAt }
              : {}),
            ...(state.bountyActivity.targetClaimedAt && state.bountyActivity.targetClaimedAt > 0
              ? { targetClaimedAt: state.bountyActivity.targetClaimedAt }
              : {}),
          },
        }
      : {}),
    ...(state.autoWealthTaxDay ? { autoWealthTaxDay: state.autoWealthTaxDay } : {}),
    ...(state.pendingWealthTax && state.pendingWealthTax !== "0"
      ? { pendingWealthTax: state.pendingWealthTax }
      : {}),
    npcRomance: {
      maxSlots: state.npcRomance.maxSlots,
      primaryKey: state.npcRomance.primaryKey,
      partners: state.npcRomance.partners.map((p) => ({ ...p })),
      pendingTicket: state.npcRomance.pendingTicket ? { ...state.npcRomance.pendingTicket } : null,
    },
    ...(hasPetArenaHistoryData(state.petArenaHistory)
      ? {
          petArenaHistory: {
            dateKey: state.petArenaHistory.dateKey,
            totalLoss: state.petArenaHistory.totalLoss,
            pairs: Object.fromEntries(
              Object.entries(state.petArenaHistory.pairs).map(([k, v]) => [k, { ...v }]),
            ),
          },
        }
      : {}),
  };
}
