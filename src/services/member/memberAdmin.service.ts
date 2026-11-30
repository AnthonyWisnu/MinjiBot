import {
  MemberTransactionAsset,
  MemberTransactionType,
  TenantAuditAction,
  type GroupMemberProfile,
  type Prisma,
  type TenantGroup,
} from "@prisma/client";

import {
  GroupMemberProfileRepository,
  INITIAL_LIMIT_BALANCE,
} from "../../repositories/groupMemberProfile.repository";
import { GroupMemberTransactionRepository } from "../../repositories/groupMemberTransaction.repository";
import { prisma, type PrismaTransactionClient } from "../../repositories/prismaClient";
import { TenantAuditRepository } from "../../repositories/tenantAudit.repository";
import { TenantGroupRepository } from "../../repositories/tenantGroup.repository";
import { InvalidAmountError } from "../../types/memberEconomy";
import { clampMoneyCredit, MAX_SAFE_MONEY_BIGINT } from "../../utils/currency";
import {
  CAREER_MAX_LEVEL,
  getStartupMaxEmployees,
  PRESTIGE_MAX_LEVEL,
  STARTUP_MAX_LEVEL,
} from "../rpg/careerPrestigeCatalog";
import { getCryptoMarketOverviewAt } from "../rpg/cryptoMarket.service";
import {
  DEPOSITO_DAILY_INTEREST_PERCENT,
  DEPOSITO_MAX_PRINCIPAL,
  GACHA_CARDS,
  getStockQuotesAt,
  PROPERTY_CATALOG,
} from "../rpg/rpgExpansionCatalog";
import {
  BUFF_KEYS,
  MAX_NPC_PARTNER_SLOTS,
  MAX_PET_LEVEL,
  MAX_PET_STAGE,
  MAX_PLAYER_HP,
  MAX_SKILL_STAT,
  MAX_TOOL_LEVEL,
  PET_TYPES,
  parseRpgState,
  serializeRpgState,
  TOOL_TYPES,
  type MemberRpgState,
} from "../rpg/rpgState";
import { MAX_MEMBER_LEVEL, xpRequiredForLevel } from "./level.service";
import {
  MemberEconomyService,
  generateCorrelationId,
  MAX_SAFE_ECONOMY_INT,
} from "./memberEconomy.service";
import { PROFILE_THEME_IDS } from "./profileThemes";

export interface AdminResult {
  targetJid: string;
  asset: string;
  before: number;
  after: number;
}

export interface MoneyAdminResult {
  targetJid: string;
  asset: string;
  before: bigint;
  after: bigint;
}

export interface MaxAccountResult {
  targetJid: string;
  level: number;
  experience: number;
  moneyBalance: bigint;
  bankBalance: bigint;
  pointsBalance: number;
  limitBalance: number;
  propertiesCount: number;
  depositoPrincipal: bigint;
}

const MAX_ACCOUNT_WALLET_TARGET = 500_000_000n; // Rp 500 Juta dompet
const MAX_ACCOUNT_BANK_TARGET = 5_000_000_000n; // Rp 5 Miliar bank
const MAX_ACCOUNT_STOCKS_TARGET = 315_600_000_000n; // 80% porsi investasi -> Saham (Rp 315,6 M)
const MAX_ACCOUNT_CRYPTO_TARGET = 78_900_000_000n; // 20% porsi investasi -> Kripto (Rp 78,9 M)
const MAX_ACCOUNT_POINTS_TARGET = 999_999;
const MAX_ACCOUNT_LIMIT_TARGET = 99_999;
const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000;
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export interface AddLimitAllResult {
  groupJid: string;
  amount: number;
  affectedCount: number;
}

export interface MemberInfo {
  profile: GroupMemberProfile;
  rank: string;
}

// Minimal profile store interface for finding profiles and updating bulk limits.
interface AdminProfileStore {
  findByGroupAndUser(groupJid: string, userJid: string, tx?: unknown): Promise<GroupMemberProfile | null>;
  findOrCreate?(groupJid: string, userJid: string, tx?: unknown): Promise<GroupMemberProfile>;
  addLimitToAll(groupJid: string, amount: number): Promise<{ count: number }>;
}

interface AdminTxStore {
  create(
    data: {
      profileId: string;
      groupJid: string;
      userJid: string;
      actorJid?: string;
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

interface AdminDb {
  $transaction<T>(fn: (tx: PrismaTransactionClient) => Promise<T>): Promise<T>;
}

// Minimal audit store interface for DI.
interface AdminAuditStore {
  create(input: {
    groupJid?: string;
    actorJid?: string;
    action: TenantAuditAction;
    metadata?: Prisma.InputJsonValue;
  }): Promise<unknown>;
}

// Minimal economy interface for DI.
interface AdminEconomyService {
  creditPoints(input: {
    groupJid: string;
    userJid: string;
    amount: number;
    type: "SUPER_OWNER_ADD";
  }): Promise<GroupMemberProfile>;
  setPoints(input: {
    groupJid: string;
    userJid: string;
    amount: number;
  }): Promise<GroupMemberProfile>;
  creditLimit(input: {
    groupJid: string;
    userJid: string;
    amount: number;
    type: "SUPER_OWNER_ADD";
  }): Promise<GroupMemberProfile>;
  setLimit(input: {
    groupJid: string;
    userJid: string;
    amount: number;
  }): Promise<GroupMemberProfile>;
  creditXp(input: {
    groupJid: string;
    userJid: string;
    amount: number;
    type: "SUPER_OWNER_ADD";
  }): Promise<GroupMemberProfile>;
  setXp(input: { groupJid: string; userJid: string; amount: number }): Promise<GroupMemberProfile>;
}

export class MemberAdminService {
  constructor(
    private readonly economyService: AdminEconomyService = new MemberEconomyService(),
    private readonly profileRepo: AdminProfileStore = new GroupMemberProfileRepository(),
    private readonly auditRepo: AdminAuditStore = new TenantAuditRepository(),
    private readonly txRepo: AdminTxStore = new GroupMemberTransactionRepository(),
    private readonly db: AdminDb = prisma,
  ) {}

  async addPoints(groupJid: string, targetJid: string, amount: number): Promise<AdminResult> {
    const profile = await this.economyService.creditPoints({
      groupJid,
      userJid: targetJid,
      amount,
      type: "SUPER_OWNER_ADD",
    });
    return {
      targetJid,
      asset: "Poin",
      before: profile.pointsBalance - amount,
      after: profile.pointsBalance,
    };
  }

  async setPoints(groupJid: string, targetJid: string, amount: number): Promise<AdminResult> {
    const before = await this.profileRepo.findByGroupAndUser(groupJid, targetJid);
    const profile = await this.economyService.setPoints({ groupJid, userJid: targetJid, amount });
    return {
      targetJid,
      asset: "Poin",
      before: before?.pointsBalance ?? 0,
      after: profile.pointsBalance,
    };
  }

  async addLimit(groupJid: string, targetJid: string, amount: number): Promise<AdminResult> {
    const profile = await this.economyService.creditLimit({
      groupJid,
      userJid: targetJid,
      amount,
      type: "SUPER_OWNER_ADD",
    });
    return {
      targetJid,
      asset: "Limit",
      before: profile.limitBalance - amount,
      after: profile.limitBalance,
    };
  }

  async setLimit(groupJid: string, targetJid: string, amount: number): Promise<AdminResult> {
    const before = await this.profileRepo.findByGroupAndUser(groupJid, targetJid);
    const initialBefore = before ? before.limitBalance : INITIAL_LIMIT_BALANCE;
    const profile = await this.economyService.setLimit({ groupJid, userJid: targetJid, amount });
    return {
      targetJid,
      asset: "Limit",
      before: initialBefore,
      after: profile.limitBalance,
    };
  }

  async resolveTargetTenant(groupJidOrCode: string): Promise<TenantGroup | null> {
    const tenantGroupRepo = new TenantGroupRepository();
    if (groupJidOrCode.endsWith("@g.us")) {
      return tenantGroupRepo.findByGroupJid(groupJidOrCode);
    }
    return tenantGroupRepo.findByTenantCode(groupJidOrCode);
  }

  async addLimitAll(
    groupJid: string,
    amount: number,
    actorJid: string,
  ): Promise<AddLimitAllResult> {
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > MAX_SAFE_ECONOMY_INT) {
      throw new InvalidAmountError("Jumlah harus bilangan bulat positif.");
    }

    // Unit test mock support
    if (
      typeof this.profileRepo.addLimitToAll === "function" &&
      this.profileRepo.addLimitToAll !== GroupMemberProfileRepository.prototype.addLimitToAll
    ) {
      const result = await this.profileRepo.addLimitToAll(groupJid, amount);
      await this.auditRepo.create({
        groupJid,
        actorJid,
        action: TenantAuditAction.QUOTA_ADDED,
        metadata: {
          amount,
          affectedCount: result.count,
          target: "ALL_MEMBERS",
        },
      });
      return {
        groupJid,
        amount,
        affectedCount: result.count,
      };
    }

    return prisma.$transaction(async (tx) => {
      const profiles = await tx.groupMemberProfile.findMany({
        where: { groupJid },
      });

      if (profiles.length === 0) {
        return {
          groupJid,
          amount,
          affectedCount: 0,
        };
      }

      await tx.groupMemberProfile.updateMany({
        where: { groupJid },
        data: {
          limitBalance: { increment: amount },
          totalLimitsEarned: { increment: amount },
        },
      });

      const correlationId = generateCorrelationId();
      await tx.groupMemberTransaction.createMany({
        data: profiles.map((p) => ({
          profileId: p.id,
          groupJid,
          userJid: p.userJid,
          actorJid,
          asset: MemberTransactionAsset.LIMIT,
          type: MemberTransactionType.SUPER_OWNER_ADD,
          amount,
          balanceBefore: p.limitBalance,
          balanceAfter: p.limitBalance + amount,
          correlationId,
        })),
      });

      const auditRepo = new TenantAuditRepository(tx);
      await auditRepo.create({
        groupJid,
        actorJid,
        action: TenantAuditAction.QUOTA_ADDED,
        metadata: {
          amount,
          affectedCount: profiles.length,
          target: "ALL_MEMBERS",
        },
      });

      return {
        groupJid,
        amount,
        affectedCount: profiles.length,
      };
    });
  }

  async addXp(groupJid: string, targetJid: string, amount: number): Promise<AdminResult> {
    const profile = await this.economyService.creditXp({
      groupJid,
      userJid: targetJid,
      amount,
      type: "SUPER_OWNER_ADD",
    });
    return {
      targetJid,
      asset: "XP",
      before: profile.experience - amount,
      after: profile.experience,
    };
  }

  async setXp(groupJid: string, targetJid: string, amount: number): Promise<AdminResult> {
    const before = await this.profileRepo.findByGroupAndUser(groupJid, targetJid);
    const profile = await this.economyService.setXp({ groupJid, userJid: targetJid, amount });
    return {
      targetJid,
      asset: "XP",
      before: before?.experience ?? 0,
      after: profile.experience,
    };
  }

  async getMemberInfo(groupJid: string, targetJid: string): Promise<MemberInfo | null> {
    const profile = await this.profileRepo.findByGroupAndUser(groupJid, targetJid);
    if (!profile) {
      return null;
    }

    const { resolveRank } = await import("./rank.service");
    const rank = resolveRank(profile.experience);

    return { profile, rank };
  }

  async addMoney(
    groupJid: string,
    targetJid: string,
    amount: bigint,
    actorJid?: string,
  ): Promise<MoneyAdminResult> {
    if (amount <= 0n || amount > MAX_SAFE_MONEY_BIGINT) {
      throw new InvalidAmountError(
        `Nominal harus positif dan maksimal Rp ${MAX_SAFE_MONEY_BIGINT.toLocaleString("id-ID")}.`,
      );
    }

    return this.db.$transaction(async (tx) => {
      const repo = this.profileRepo.findOrCreate
        ? this.profileRepo
        : new GroupMemberProfileRepository(tx);
      const profile = repo.findOrCreate
        ? await repo.findOrCreate(groupJid, targetJid, tx)
        : await tx.groupMemberProfile.upsert({
            where: { groupJid_userJid: { groupJid, userJid: targetJid } },
            create: { groupJid, userJid: targetJid },
            update: {},
          });
      const credit = clampMoneyCredit(profile.moneyBalance, amount);
      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          moneyBalance: { increment: credit },
          ...(credit > 0n ? { totalMoneyEarned: { increment: credit } } : {}),
        },
      });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid: targetJid,
          actorJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.SUPER_OWNER_ADD,
          amount: credit,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId: generateCorrelationId(),
          note: "super_owner_addmoney",
        },
        tx,
      );
      return {
        targetJid,
        asset: "Uang Dompet",
        before: profile.moneyBalance,
        after: updated.moneyBalance,
      };
    });
  }

  async setMoney(
    groupJid: string,
    targetJid: string,
    amount: bigint,
    actorJid?: string,
  ): Promise<MoneyAdminResult> {
    if (amount < 0n || amount > MAX_SAFE_MONEY_BIGINT) {
      throw new InvalidAmountError(
        `Nominal harus antara Rp 0 sampai Rp ${MAX_SAFE_MONEY_BIGINT.toLocaleString("id-ID")}.`,
      );
    }

    return this.db.$transaction(async (tx) => {
      const repo = this.profileRepo.findOrCreate
        ? this.profileRepo
        : new GroupMemberProfileRepository(tx);
      const profile = repo.findOrCreate
        ? await repo.findOrCreate(groupJid, targetJid, tx)
        : await tx.groupMemberProfile.upsert({
            where: { groupJid_userJid: { groupJid, userJid: targetJid } },
            create: { groupJid, userJid: targetJid },
            update: {},
          });
      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: { moneyBalance: amount },
      });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid: targetJid,
          actorJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.SUPER_OWNER_SET,
          amount,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId: generateCorrelationId(),
          note: "super_owner_setmoney",
        },
        tx,
      );
      return {
        targetJid,
        asset: "Uang Dompet",
        before: profile.moneyBalance,
        after: updated.moneyBalance,
      };
    });
  }

  async maxOutMemberAccount(
    groupJid: string,
    targetJid: string,
    actorJid?: string,
    now: Date = new Date(),
  ): Promise<MaxAccountResult> {
    const nowMs = now.getTime();
    const expiry30d = nowMs + THIRTY_DAYS_MS;
    const minLevel1000Xp = xpRequiredForLevel(MAX_MEMBER_LEVEL);

    return this.db.$transaction(async (tx) => {
      const profile = this.profileRepo.findOrCreate
        ? await this.profileRepo.findOrCreate(groupJid, targetJid, tx)
        : await tx.groupMemberProfile.upsert({
            where: { groupJid_userJid: { groupJid, userJid: targetJid } },
            create: { groupJid, userJid: targetJid },
            update: {},
          });

      const currentState = parseRpgState(profile.rpgState);

      const nextProperties = { ...currentState.properties };
      let propertiesCount = 0;
      for (const spec of PROPERTY_CATALOG) {
        const qty = Math.max(nextProperties[spec.id] ?? 0, spec.maxOwned);
        nextProperties[spec.id] = qty;
        propertiesCount += qty;
      }

      const nextPets = { ...currentState.pets };
      for (const pet of PET_TYPES) {
        nextPets[pet] = {
          level: MAX_PET_LEVEL,
          exp: 0,
          hunger: 100,
          stage: MAX_PET_STAGE,
        };
      }

      const enchantByTool: Record<(typeof TOOL_TYPES)[number], { id: "boss_slayer" | "fortress" | "vein_seeker" | "treasure_catch"; tier: "mythic" }> = {
        sword: { id: "boss_slayer", tier: "mythic" },
        armor: { id: "fortress", tier: "mythic" },
        pickaxe: { id: "vein_seeker", tier: "mythic" },
        fishingrod: { id: "treasure_catch", tier: "mythic" },
      };
      const nextTools = { ...currentState.tools };
      for (const tool of TOOL_TYPES) {
        nextTools[tool] = {
          level: MAX_TOOL_LEVEL,
          durability: 100,
          enchant: enchantByTool[tool],
        };
      }

      const nextSkills = { ...currentState.skills };
      for (const sk of ["str", "agi", "luk", "int", "cha"] as const) {
        nextSkills[sk] = MAX_SKILL_STAT;
      }

      const nextBuffs = { ...currentState.buffs };
      for (const bk of BUFF_KEYS) {
        nextBuffs[bk] = Math.max(nextBuffs[bk], expiry30d);
      }

      const nextCards = { ...currentState.cards };
      for (const card of GACHA_CARDS) {
        nextCards[card.id] = Math.max(nextCards[card.id] ?? 0, 1);
      }

      const nextThemes = Array.from(new Set([...currentState.ownedThemes, ...PROFILE_THEME_IDS]));
      const maturedBoughtAt = Math.max(1, nowMs - FORTY_EIGHT_HOURS_MS);

      // Pastikan portofolio Saham minimal Rp 315,6 M (80% alokasi investasi)
      const stockQuotes = getStockQuotesAt(now);
      const nextStocks = { ...currentState.stocks };
      let currentStockVal = 0n;
      for (const q of stockQuotes) {
        const held = nextStocks[q.ticker];
        if (held && held.lots > 0) {
          currentStockVal += q.lotPrice * BigInt(held.lots);
        }
      }
      if (currentStockVal < MAX_ACCOUNT_STOCKS_TARGET && stockQuotes.length > 0) {
        const shortfall = MAX_ACCOUNT_STOCKS_TARGET - currentStockVal;
        const perStockBudget = shortfall / BigInt(stockQuotes.length);
        for (const q of stockQuotes) {
          if (q.lotPrice <= 0n) continue;
          const addLots = Number((perStockBudget + q.lotPrice - 1n) / q.lotPrice);
          if (addLots <= 0) continue;
          const prev = nextStocks[q.ticker];
          const prevLots = prev?.lots ?? 0;
          const totalLots = prevLots + addLots;
          const prevAvg = prev ? BigInt(prev.avgPrice) : q.lotPrice;
          const weightedAvg = (prevAvg * BigInt(prevLots) + q.lotPrice * BigInt(addLots)) / BigInt(totalLots);
          nextStocks[q.ticker] = {
            lots: totalLots,
            avgPrice: weightedAvg.toString(),
            boughtAt: prev?.boughtAt && prev.boughtAt > 0 ? prev.boughtAt : maturedBoughtAt,
          };
        }
      }

      // Pastikan portofolio Kripto minimal Rp 78,9 M (20% alokasi investasi)
      const cryptoQuotes = getCryptoMarketOverviewAt(now).quotes;
      const nextCrypto = { ...currentState.crypto };
      const nextCryptoMeta = { ...currentState.cryptoMeta };
      let currentCryptoVal = 0n;
      for (const cq of cryptoQuotes) {
        const qty = nextCrypto[cq.symbol] ?? 0;
        if (qty > 0) {
          currentCryptoVal += cq.price * BigInt(qty);
        }
      }
      if (currentCryptoVal < MAX_ACCOUNT_CRYPTO_TARGET && cryptoQuotes.length > 0) {
        const shortfall = MAX_ACCOUNT_CRYPTO_TARGET - currentCryptoVal;
        const perCoinBudget = shortfall / BigInt(cryptoQuotes.length);
        for (const cq of cryptoQuotes) {
          if (cq.price <= 0n) continue;
          const addUnits = Number((perCoinBudget + cq.price - 1n) / cq.price);
          if (addUnits <= 0) continue;
          const prevUnits = nextCrypto[cq.symbol] ?? 0;
          const totalUnits = prevUnits + addUnits;
          const prevMeta = nextCryptoMeta[cq.symbol];
          const prevAvg = prevMeta?.avgPrice ? BigInt(prevMeta.avgPrice) : cq.price;
          const weightedAvg =
            (prevAvg * BigInt(prevUnits) + cq.price * BigInt(addUnits)) / BigInt(totalUnits);
          nextCrypto[cq.symbol] = totalUnits;
          nextCryptoMeta[cq.symbol] = {
            boughtAt: prevMeta?.boughtAt && prevMeta.boughtAt > 0 ? prevMeta.boughtAt : maturedBoughtAt,
            avgPrice: weightedAvg.toString(),
          };
        }
      }

      const nextState: MemberRpgState = {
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
        ownedThemes: nextThemes,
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
      };

      const targetXp = Math.max(profile.experience, minLevel1000Xp);
      const targetPoints = Math.max(profile.pointsBalance, MAX_ACCOUNT_POINTS_TARGET);
      const targetLimit = Math.max(profile.limitBalance, MAX_ACCOUNT_LIMIT_TARGET);
      const targetMoney =
        profile.moneyBalance > MAX_ACCOUNT_WALLET_TARGET
          ? profile.moneyBalance
          : MAX_ACCOUNT_WALLET_TARGET;
      const targetBank =
        profile.bankBalance > MAX_ACCOUNT_BANK_TARGET
          ? profile.bankBalance
          : MAX_ACCOUNT_BANK_TARGET;

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          level: MAX_MEMBER_LEVEL,
          experience: targetXp,
          pointsBalance: targetPoints,
          limitBalance: targetLimit,
          moneyBalance: targetMoney,
          bankBalance: targetBank,
          rpgState: serializeRpgState(nextState),
        },
      });

      const correlationId = generateCorrelationId();
      const ledgerChanges: {
        asset: MemberTransactionAsset;
        before: bigint;
        after: bigint;
      }[] = [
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
          await this.txRepo.create(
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

      if (this.auditRepo instanceof TenantAuditRepository) {
        await new TenantAuditRepository(tx).create({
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
        });
      } else {
        await this.auditRepo.create({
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
        });
      }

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
}

export const memberAdminService = new MemberAdminService();
