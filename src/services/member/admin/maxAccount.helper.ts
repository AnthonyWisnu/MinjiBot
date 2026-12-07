import { MemberTransactionAsset, MemberTransactionType, TenantAuditAction } from "@prisma/client";
import { TenantAuditRepository } from "../../../repositories/tenantAudit.repository";
import {
  CAREER_MAX_LEVEL,
  getStartupMaxEmployees,
  PRESTIGE_MAX_LEVEL,
  STARTUP_MAX_LEVEL,
} from "../../rpg/careerPrestigeCatalog";
import { getCryptoMarketOverviewAt } from "../../rpg/crypto/cryptoQuotes";
import { CRYPTO_MICRO_UNITS, CRYPTO_PRICE_MICRO_SCALE } from "../../rpg/crypto/crypto.constants";
import { getCryptoHoldingMicroUnits } from "../../rpg/crypto/cryptoFifo.helper";
import {
  computeCeilMicroUnitsFromIdr,
  computeMicroUnitsValueIdr,
  microUnitsToDisplayNumber,
} from "../../rpg/crypto/cryptoUnits.helper";
import { lockMemberProfilesInTx } from "../../rpg/economy/concurrencyLock.helper";
import {
  DEPOSITO_DAILY_INTEREST_PERCENT,
  DEPOSITO_MAX_PRINCIPAL,
  GACHA_CARDS,
  getStockQuotesAt,
  PROPERTY_CATALOG,
} from "../../rpg/rpgExpansionCatalog";
import {
  BUFF_KEYS,
  MAX_NPC_PARTNER_SLOTS,
  MAX_PET_LEVEL,
  MAX_PET_STAGE,
  MAX_PLAYER_HP,
  MAX_SKILL_STAT,
  MAX_TOOL_LEVEL,
  type MemberRpgState,
  PET_TYPES,
  TOOL_TYPES,
  parseRpgState,
  serializeRpgState,
} from "../../rpg/rpgState";
import { MAX_MEMBER_LEVEL, xpRequiredForLevel } from "../level.service";
import { generateCorrelationId } from "../memberEconomy.service";
import { PROFILE_THEME_IDS } from "../profileThemes";
import type {
  AdminAuditStore,
  AdminDb,
  AdminProfileStore,
  AdminTxStore,
  MaxAccountResult,
} from "./memberAdmin.types";

const MAX_ACCOUNT_WALLET_TARGET = 150_000_000n;
const MAX_ACCOUNT_BANK_TARGET = 1_000_000_000n;
const MAX_ACCOUNT_STOCKS_TARGET = 2_000_000_000n;
const MAX_ACCOUNT_CRYPTO_TARGET = 1_000_000_000n;
const MAX_ACCOUNT_POINTS_TARGET = 999_999;
const MAX_ACCOUNT_LIMIT_TARGET = 99_999;
const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000;
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

function fillStocksToTarget(
  currentState: MemberRpgState,
  now: Date,
  maturedBoughtAt: number,
): MemberRpgState["stocks"] {
  const stockQuotes = getStockQuotesAt(now);
  const nextStocks = { ...currentState.stocks };
  let currentStockVal = 0n;
  for (const q of stockQuotes) {
    const held = nextStocks[q.ticker];
    if (held && held.lots > 0) currentStockVal += q.lotPrice * BigInt(held.lots);
  }
  if (currentStockVal < MAX_ACCOUNT_STOCKS_TARGET && stockQuotes.length > 0) {
    const perStockBudget =
      (MAX_ACCOUNT_STOCKS_TARGET - currentStockVal) / BigInt(stockQuotes.length);
    for (const q of stockQuotes) {
      if (q.lotPrice <= 0n) continue;
      const addLots = Number((perStockBudget + q.lotPrice - 1n) / q.lotPrice);
      if (addLots <= 0) continue;
      const prev = nextStocks[q.ticker];
      const prevLots = prev?.lots ?? 0;
      const totalLots = prevLots + addLots;
      const prevAvg = prev ? BigInt(prev.avgPrice) : q.lotPrice;
      nextStocks[q.ticker] = {
        lots: totalLots,
        avgPrice: (
          (prevAvg * BigInt(prevLots) + q.lotPrice * BigInt(addLots)) /
          BigInt(totalLots)
        ).toString(),
        boughtAt: prev?.boughtAt && prev.boughtAt > 0 ? prev.boughtAt : maturedBoughtAt,
      };
    }
  }
  return nextStocks;
}

function fillCryptoToTarget(
  currentState: MemberRpgState,
  now: Date,
  maturedBoughtAt: number,
): { nextCrypto: MemberRpgState["crypto"]; nextCryptoMeta: MemberRpgState["cryptoMeta"] } {
  const cryptoQuotes = getCryptoMarketOverviewAt(now).quotes;
  const nextCrypto = { ...currentState.crypto };
  const nextCryptoMeta = { ...currentState.cryptoMeta };
  let currentCryptoVal = 0n;
  for (const cq of cryptoQuotes) {
    const heldMicro = getCryptoHoldingMicroUnits(
      nextCrypto[cq.symbol] ?? 0,
      nextCryptoMeta[cq.symbol],
    );
    if (heldMicro > 0n) {
      currentCryptoVal += computeMicroUnitsValueIdr(heldMicro, cq.priceMicroIdr);
    }
  }
  if (currentCryptoVal < MAX_ACCOUNT_CRYPTO_TARGET && cryptoQuotes.length > 0) {
    const perCoinBudget =
      (MAX_ACCOUNT_CRYPTO_TARGET - currentCryptoVal) / BigInt(cryptoQuotes.length);
    for (const cq of cryptoQuotes) {
      if (cq.priceMicroIdr <= 0n) continue;
      const addMicro = computeCeilMicroUnitsFromIdr(perCoinBudget, cq.priceMicroIdr);
      if (addMicro <= 0n) continue;
      const prevMicro = getCryptoHoldingMicroUnits(
        nextCrypto[cq.symbol] ?? 0,
        nextCryptoMeta[cq.symbol],
      );
      const totalMicro = prevMicro + addMicro;
      const prevMeta = nextCryptoMeta[cq.symbol];
      const prevUnitIdr =
        prevMeta?.avgPrice && /^\d+$/.test(prevMeta.avgPrice)
          ? BigInt(prevMeta.avgPrice)
          : cq.priceMicroIdr / CRYPTO_PRICE_MICRO_SCALE;
      const curUnitIdr = cq.priceMicroIdr / CRYPTO_PRICE_MICRO_SCALE;
      const totalCostNum = prevMicro * prevUnitIdr + addMicro * curUnitIdr;
      const newAvgIdr = totalMicro > 0n ? totalCostNum / totalMicro : curUnitIdr;
      const displayQty = microUnitsToDisplayNumber(totalMicro);
      nextCrypto[cq.symbol] = displayQty;
      nextCryptoMeta[cq.symbol] = {
        boughtAt: prevMeta?.boughtAt && prevMeta.boughtAt > 0 ? prevMeta.boughtAt : maturedBoughtAt,
        microUnits: totalMicro.toString(),
        avgPrice: newAvgIdr.toString(),
        batches: [
          {
            qty: displayQty,
            qtyMicro: totalMicro.toString(),
            costBasisIdr: ((totalMicro * newAvgIdr) / CRYPTO_MICRO_UNITS).toString(),
            boughtAtMs: maturedBoughtAt,
            boughtActiveMs: 0,
            price: cq.priceMicroIdr.toString(),
          },
        ],
      };
    }
  }
  return { nextCrypto, nextCryptoMeta };
}

function buildMaxRpgState(
  currentState: MemberRpgState,
  now: Date,
): { nextState: MemberRpgState; propertiesCount: number } {
  const nowMs = now.getTime();
  const expiry30d = nowMs + THIRTY_DAYS_MS;
  const maturedBoughtAt = Math.max(1, nowMs - FORTY_EIGHT_HOURS_MS);

  const nextProperties = { ...currentState.properties };
  let propertiesCount = 0;
  for (const spec of PROPERTY_CATALOG) {
    const qty = Math.max(nextProperties[spec.id] ?? 0, spec.maxOwned);
    nextProperties[spec.id] = qty;
    propertiesCount += qty;
  }

  const nextPets = { ...currentState.pets };
  for (const pet of PET_TYPES) {
    nextPets[pet] = { level: MAX_PET_LEVEL, exp: 0, hunger: 100, stage: MAX_PET_STAGE };
  }

  const enchantByTool: Record<
    (typeof TOOL_TYPES)[number],
    { id: "boss_slayer" | "fortress" | "vein_seeker" | "treasure_catch"; tier: "divine" }
  > = {
    sword: { id: "boss_slayer", tier: "divine" },
    armor: { id: "fortress", tier: "divine" },
    pickaxe: { id: "vein_seeker", tier: "divine" },
    fishingrod: { id: "treasure_catch", tier: "divine" },
  };
  const nextTools = { ...currentState.tools };
  for (const tool of TOOL_TYPES) {
    nextTools[tool] = { level: MAX_TOOL_LEVEL, durability: 100, enchant: enchantByTool[tool] };
  }

  const nextSkills = { ...currentState.skills };
  for (const sk of ["str", "agi", "luk", "int", "cha"] as const) nextSkills[sk] = MAX_SKILL_STAT;

  const nextBuffs = { ...currentState.buffs };
  for (const bk of BUFF_KEYS) nextBuffs[bk] = Math.max(nextBuffs[bk], expiry30d);

  const nextCards = { ...currentState.cards };
  for (const card of GACHA_CARDS) nextCards[card.id] = Math.max(nextCards[card.id] ?? 0, 1);

  const nextStocks = fillStocksToTarget(currentState, now, maturedBoughtAt);
  const { nextCrypto, nextCryptoMeta } = fillCryptoToTarget(currentState, now, maturedBoughtAt);

  return {
    propertiesCount,
    nextState: {
      ...currentState,
      hp: MAX_PLAYER_HP,
      jailedUntil: 0,
      ugdUntil: 0,
      prestige: PRESTIGE_MAX_LEVEL,
      skills: nextSkills,
      career: {
        jobId: "konglomerat",
        level: CAREER_MAX_LEVEL,
        shiftsDone: Math.max(15, currentState.career?.shiftsDone ?? 0),
      },
      startup: {
        name: currentState.startup?.name ?? "Minji Imperial Holding",
        level: STARTUP_MAX_LEVEL,
        employees: getStartupMaxEmployees(STARTUP_MAX_LEVEL),
        lastDividendAt: currentState.startup?.lastDividendAt ?? 0,
      },
      tools: nextTools,
      pets: nextPets,
      properties: nextProperties,
      stocks: nextStocks,
      crypto: nextCrypto,
      cryptoMeta: nextCryptoMeta,
      deposito: {
        principal: DEPOSITO_MAX_PRINCIPAL.toString(),
        depositedAt:
          currentState.deposito?.depositedAt && currentState.deposito.depositedAt > 0
            ? currentState.deposito.depositedAt
            : nowMs,
        ratePercent: DEPOSITO_DAILY_INTEREST_PERCENT,
      },
      cards: nextCards,
      ownedThemes: Array.from(new Set([...currentState.ownedThemes, ...PROFILE_THEME_IDS])),
      buffs: nextBuffs,
      insurances: {
        brankas: Math.max(currentState.insurances.brankas, expiry30d),
        bpjs: Math.max(currentState.insurances.bpjs, expiry30d),
        pengacara: Math.max(currentState.insurances.pengacara, expiry30d),
      },
      npcRomance: {
        ...currentState.npcRomance,
        maxSlots: Math.max(currentState.npcRomance.maxSlots, MAX_NPC_PARTNER_SLOTS),
      },
    },
  };
}

export async function executeMaxOutMemberAccount(
  deps: {
    profileRepo: AdminProfileStore;
    txRepo: AdminTxStore;
    auditRepo: AdminAuditStore;
    db: AdminDb;
  },
  groupJid: string,
  targetJid: string,
  actorJid?: string,
  now: Date = new Date(),
): Promise<MaxAccountResult> {
  const minLevel1000Xp = xpRequiredForLevel(MAX_MEMBER_LEVEL);

  return deps.db.$transaction(async (tx) => {
    await lockMemberProfilesInTx(tx, groupJid, targetJid);
    const profile = deps.profileRepo.findOrCreate
      ? await deps.profileRepo.findOrCreate(groupJid, targetJid, tx)
      : await tx.groupMemberProfile.upsert({
          where: { groupJid_userJid: { groupJid, userJid: targetJid } },
          create: { groupJid, userJid: targetJid },
          update: {},
        });

    const { nextState, propertiesCount } = buildMaxRpgState(parseRpgState(profile.rpgState), now);
    const updated = await tx.groupMemberProfile.update({
      where: { id: profile.id },
      data: {
        level: MAX_MEMBER_LEVEL,
        experience: Math.max(profile.experience, minLevel1000Xp),
        pointsBalance: Math.max(profile.pointsBalance, MAX_ACCOUNT_POINTS_TARGET),
        limitBalance: Math.max(profile.limitBalance, MAX_ACCOUNT_LIMIT_TARGET),
        moneyBalance:
          profile.moneyBalance > MAX_ACCOUNT_WALLET_TARGET
            ? profile.moneyBalance
            : MAX_ACCOUNT_WALLET_TARGET,
        bankBalance:
          profile.bankBalance > MAX_ACCOUNT_BANK_TARGET
            ? profile.bankBalance
            : MAX_ACCOUNT_BANK_TARGET,
        rpgState: serializeRpgState(nextState),
      },
    });

    const correlationId = generateCorrelationId();
    const ledgerChanges: { asset: MemberTransactionAsset; before: bigint; after: bigint }[] = [
      {
        asset: MemberTransactionAsset.EXPERIENCE,
        before: BigInt(profile.experience),
        after: BigInt(updated.experience),
      },
      {
        asset: MemberTransactionAsset.POINT,
        before: BigInt(profile.pointsBalance),
        after: BigInt(updated.pointsBalance),
      },
      {
        asset: MemberTransactionAsset.LIMIT,
        before: BigInt(profile.limitBalance),
        after: BigInt(updated.limitBalance),
      },
      {
        asset: MemberTransactionAsset.MONEY,
        before: profile.moneyBalance,
        after: updated.moneyBalance,
      },
      {
        asset: MemberTransactionAsset.BANK,
        before: profile.bankBalance,
        after: updated.bankBalance,
      },
    ];

    for (const entry of ledgerChanges) {
      if (entry.after !== entry.before) {
        await deps.txRepo.create(
          {
            profileId: profile.id,
            groupJid,
            userJid: targetJid,
            actorJid,
            asset: entry.asset,
            type: MemberTransactionType.SUPER_OWNER_SET,
            amount: entry.after - entry.before,
            balanceBefore: entry.before,
            balanceAfter: entry.after,
            correlationId,
            note: "super_owner_maxakun",
          },
          tx,
        );
      }
    }

    const auditPayload = {
      groupJid,
      actorJid,
      action: TenantAuditAction.QUOTA_SET,
      metadata: {
        source: "super_owner_maxakun",
        targetUserJid: targetJid,
        level: MAX_MEMBER_LEVEL,
        propertiesCount,
        depositoPrincipal: DEPOSITO_MAX_PRINCIPAL.toString(),
      },
    };
    if (deps.auditRepo instanceof TenantAuditRepository)
      await new TenantAuditRepository(tx).create(auditPayload);
    else await deps.auditRepo.create(auditPayload);

    return {
      targetJid,
      level: updated.level,
      experience: updated.experience,
      moneyBalance: updated.moneyBalance,
      bankBalance: updated.bankBalance,
      pointsBalance: updated.pointsBalance,
      limitBalance: updated.limitBalance,
      propertiesCount,
      depositoPrincipal: DEPOSITO_MAX_PRINCIPAL,
    };
  });
}
