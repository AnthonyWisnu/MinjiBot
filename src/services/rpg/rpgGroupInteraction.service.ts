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
  maxBigInt,
  minBigInt,
  percentOfBigInt,
  scaleMoneyByLevel,
} from "../../utils/currency";
import { normalizeUserJid } from "../../utils/jid";
import { isFlashWeatherActive } from "../group/groupFlashEvent.cache";
import { applyGroupXpEvent } from "../group/groupXpEvent.cache";
import { generateCorrelationId } from "../member/memberEconomy.service";
import { defaultRandom, type RandomProvider } from "../member/randomProvider";
import {
  ATTACK_COOLDOWN_MS,
  BUSINESS_COOLDOWN_MS,
  DUNGEON_COOLDOWN_MS,
} from "./cooldownCatalog";
import { applyPrestigeMoneyBoost, applyPrestigeXpBoost } from "./careerPrestigeCatalog";
import { calculatePlayerCombatPower } from "./rpgInfinite.service";
import {
  applyPhonixActiveXpBonus,
  computeDungeonPowerBonusPct,
  computeGearDurabilityWear,
  ENCHANT_BOSS_SLAYER_PCT,
  ENCHANT_EXECUTIONER_CRIT,
  ENCHANT_EXECUTIONER_MONEY_PCT,
  ENCHANT_THORNS_BOSS_DMG_PCT,
  ENCHANT_THORNS_PCT,
  ENCHANT_VAMPIRIC_HEAL,
  resolveDungeonPetSynergy,
  resolveFatalHpSurvival,
} from "./rpgCatalog";
import {
  computeBossHpDamage,
  getArmorFortressPvpMult,
  getFeaturedPet,
  getRemainingCooldownMs,
  getRemainingUgdMs,
  isInsuranceActive,
  MAX_PLAYER_HP,
  parseRpgState,
  serializeRpgState,
  withCrateDelta,
  withHp,
  withItemsDelta,
  withToolsDurabilityDelta,
  withUgdUntil,
  withUpdatedCooldown,
  type CrateType,
} from "./rpgState";

export { ATTACK_COOLDOWN_MS, BUSINESS_COOLDOWN_MS, DUNGEON_COOLDOWN_MS };

export const BUSINESS_CAPITAL_PER_PERSON = 1_000_000n;
const UGD_DURATION_MS = 15 * 60 * 1000;
const UGD_STABILIZED_HP = 30;
const ATTACK_MIN_TARGET_WALLET = 500_000n;
const ATTACK_MAX_LOOT = 10_000_000n;
const DUNGEON_LOBBY_TTL_MS = 10 * 60 * 1000;
const MAX_DUNGEON_LOBBIES = 100;
const MAX_DUNGEON_PLAYERS = 4;

const BUSINESS_VENTURES = [
  "Kafe Kopi Kekinian & Roastery",
  "Ekspor Keripik Pedas Sultan",
  "Studio Game & Top-Up Voucher",
  "Proyek Villa Glamping Puncak",
  "Franchise Dimsum 24 Jam",
] as const;

const DUNGEON_BOSSES = [
  "Raja Lich Menara Hitam",
  "Kraken Lautan Dalam",
  "Golem Obsidian Raksasa",
  "Kaisar Iblis Kawah Merah",
] as const;

export interface GroupBusinessResult {
  ventureName: string;
  profitable: boolean;
  participants: string[];
  capitalPerPerson: bigint;
  netDeltaPerPerson: bigint;
  xpGained: number;
}

export interface DungeonLobby {
  groupJid: string;
  hostJid: string;
  players: string[];
  createdAt: number;
  expiresAt: number;
}

export interface DungeonRunResult {
  bossName: string;
  berserk: boolean;
  won: boolean;
  teamPower: number;
  bossPower: number;
  members: {
    userJid: string;
    moneyGained: bigint;
    xpGained: number;
    hpLost: number;
    hpAfter: number;
    crateGained: CrateType | null;
    itemsGained: Record<string, number>;
  }[];
}

export interface AttackPlayerResult {
  success: boolean;
  attackerJid: string;
  targetJid: string;
  attackerPower: number;
  defenderPower: number;
  damageDealt: number;
  targetHpAfter: number;
  attackerHpAfter: number;
  sentToUgd: boolean;
  ugdMinutes: number;
  moneyLooted: bigint;
  attackerMoney: bigint;
  targetMoney: bigint;
}

interface GroupRpgProfileStore {
  findOrCreate(groupJid: string, userJid: string, tx?: unknown): Promise<GroupMemberProfile>;
  findByGroupAndUser(
    groupJid: string,
    userJid: string,
    tx?: unknown,
  ): Promise<GroupMemberProfile | null>;
}

interface GroupRpgTxStore {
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

interface GroupRpgTx {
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

interface GroupRpgDb {
  $transaction<T>(fn: (tx: GroupRpgTx) => Promise<T>): Promise<T>;
}

export class RpgGroupInteractionService {
  private readonly dungeonLobbies = new Map<string, DungeonLobby>();

  constructor(
    private readonly profileRepo: GroupRpgProfileStore = new GroupMemberProfileRepository(),
    private readonly txRepo: GroupRpgTxStore = new GroupMemberTransactionRepository(),
    private readonly random: RandomProvider = defaultRandom,
    private readonly db: GroupRpgDb = prisma,
  ) {}

  // ---- 1. .berbisnis @tag1 [@tag2] [@tag3] ----

  async runGroupBusiness(
    groupJid: string,
    initiatorJid: string,
    rawPartnerJids: string[],
    now: Date = new Date(),
  ): Promise<GroupBusinessResult> {
    const normInit = normalizeUserJid(initiatorJid);
    const uniquePartners: string[] = [];
    for (const raw of rawPartnerJids) {
      const norm = normalizeUserJid(raw);
      if (norm && norm !== normInit && !uniquePartners.includes(norm)) {
        uniquePartners.push(norm);
      }
    }

    if (uniquePartners.length === 0 || uniquePartners.length > 3) {
      throw new AppUserError(
        "Tag 1 sampai 3 teman grup untuk patungan bisnis!\nContoh: .berbisnis @teman1 @teman2",
      );
    }

    const participants = [normInit, ...uniquePartners];
    const nowMs = now.getTime();
    const profitable = this.random.chance(0.75);
    const ventureName =
      BUSINESS_VENTURES[this.random.intBetween(0, BUSINESS_VENTURES.length - 1)] ??
      BUSINESS_VENTURES[0];
    const baseGross = BigInt(this.random.intBetween(2_000_000, 3_200_000));
    const synergyBasis = BigInt(100 + uniquePartners.length * 20); // +20% per rekan bisnis!
    const grossReturn = (baseGross * synergyBasis) / 100n;
    const profitEach =
      grossReturn > BUSINESS_CAPITAL_PER_PERSON
        ? grossReturn - BUSINESS_CAPITAL_PER_PERSON
        : 0n;
    const lossEach = percentOfBigInt(BUSINESS_CAPITAL_PER_PERSON, 60); // Rp 600.000 modal hangus jika rugi
    const xpGained = applyGroupXpEvent(groupJid, profitable ? 120 + uniquePartners.length * 25 : 45, nowMs);
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      const profiles: GroupMemberProfile[] = [];
      for (const jid of participants) {
        const p = await this.profileRepo.findOrCreate(groupJid, jid, tx);
        profiles.push(p);
      }

      if (!profiles[0]) {
        throw new AppUserError("Profil inisiator bisnis tidak ditemukan.");
      }

      for (let i = 0; i < profiles.length; i += 1) {
        const p = profiles[i];
        if (!p) continue;
        const pState = parseRpgState(p.rpgState);
        const cdRem = getRemainingCooldownMs(pState, "berbisnis", BUSINESS_COOLDOWN_MS, nowMs);
        if (cdRem > 0) {
          const phone = p.userJid.split("@")[0] ?? p.userJid;
          const label = i === 0 ? "Tim bisnismu" : `@${phone}`;
          throw new AppUserError(
            `${label} masih dalam cooldown .berbisnis! Bisa patungan lagi dalam *${formatRemainingDuration(cdRem)}*.`,
          );
        }
        if (p.moneyBalance < BUSINESS_CAPITAL_PER_PERSON) {
          const phone = p.userJid.split("@")[0] ?? p.userJid;
          throw new AppUserError(
            `Dompet @${phone} belum cukup untuk modal patungan (${formatRupiah(BUSINESS_CAPITAL_PER_PERSON)}).`,
          );
        }
      }

      for (const p of profiles) {
        const nextParticipantState = withUpdatedCooldown(
          parseRpgState(p.rpgState),
          "berbisnis",
          nowMs,
        );

        if (profitable) {
          const gained = clampMoneyCredit(p.moneyBalance, profitEach);
          const winRes = await tx.groupMemberProfile.updateMany({
            where: { id: p.id, moneyBalance: { gte: BUSINESS_CAPITAL_PER_PERSON } },
            data: {
              ...(gained > 0n
                ? {
                    moneyBalance: { increment: gained },
                    totalMoneyEarned: { increment: gained },
                  }
                : {}),
              experience: { increment: xpGained },
              rpgState: serializeRpgState(nextParticipantState),
            },
          });
          if (winRes.count === 0) {
            throw new AppUserError("Saldo modal salah satu partner berubah saat memproses bisnis.");
          }
          const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: p.id } });

          await this.txRepo.create(
            {
              profileId: p.id,
              groupJid,
              userJid: p.userJid,
              actorJid: normInit,
              asset: MemberTransactionAsset.MONEY,
              type: MemberTransactionType.RPG_EARN,
              amount: gained,
              balanceBefore: p.moneyBalance,
              balanceAfter: updated.moneyBalance,
              correlationId,
              note: "berbisnis_profit",
            },
            tx,
          );
        } else {
          const debitRes = await tx.groupMemberProfile.updateMany({
            where: { id: p.id, moneyBalance: { gte: BUSINESS_CAPITAL_PER_PERSON } },
            data: {
              moneyBalance: { decrement: lossEach },
              experience: { increment: xpGained },
              rpgState: serializeRpgState(nextParticipantState),
            },
          });
          if (debitRes.count === 0) {
            throw new AppUserError("Saldo salah satu partner berubah saat memproses bisnis.");
          }
          const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: p.id } });

          await this.txRepo.create(
            {
              profileId: p.id,
              groupJid,
              userJid: p.userJid,
              actorJid: normInit,
              asset: MemberTransactionAsset.MONEY,
              type: MemberTransactionType.RPG_LOSS,
              amount: -lossEach,
              balanceBefore: p.moneyBalance,
              balanceAfter: updated.moneyBalance,
              correlationId,
              note: "berbisnis_loss",
            },
            tx,
          );
        }
      }

      return {
        ventureName,
        profitable,
        participants,
        capitalPerPerson: BUSINESS_CAPITAL_PER_PERSON,
        netDeltaPerPerson: profitable ? profitEach : -lossEach,
        xpGained,
      };
    });
  }

  // ---- 2. .dungeon [join|mulai|batal] (Co-Op 1-4 Pemain) ----

  getDungeonLobby(groupJid: string, nowMs = Date.now()): DungeonLobby | null {
    this.sweepExpiredLobbies(nowMs);
    return this.dungeonLobbies.get(groupJid) ?? null;
  }

  async createOrInspectDungeonLobby(
    groupJid: string,
    userJid: string,
    nowMs = Date.now(),
  ): Promise<{ created: boolean; lobby: DungeonLobby }> {
    this.sweepExpiredLobbies(nowMs);
    const existing = this.dungeonLobbies.get(groupJid);
    if (existing) {
      return { created: false, lobby: existing };
    }

    const normUser = normalizeUserJid(userJid);
    await this.assertReadyForDungeon(groupJid, normUser, nowMs);

    if (this.dungeonLobbies.size >= MAX_DUNGEON_LOBBIES) {
      const oldestKey = this.dungeonLobbies.keys().next().value;
      if (oldestKey) {
        this.dungeonLobbies.delete(oldestKey);
      }
    }

    const lobby: DungeonLobby = {
      groupJid,
      hostJid: normUser,
      players: [normUser],
      createdAt: nowMs,
      expiresAt: nowMs + DUNGEON_LOBBY_TTL_MS,
    };
    this.dungeonLobbies.set(groupJid, lobby);
    return { created: true, lobby };
  }

  async joinDungeonLobby(
    groupJid: string,
    userJid: string,
    nowMs = Date.now(),
  ): Promise<DungeonLobby> {
    this.sweepExpiredLobbies(nowMs);
    const lobby = this.dungeonLobbies.get(groupJid);
    if (!lobby) {
      throw new AppUserError("Belum ada lobby dungeon di grup ini. Ketik *.dungeon* untuk membuat!");
    }

    const normUser = normalizeUserJid(userJid);
    if (lobby.players.includes(normUser)) {
      throw new AppUserError("Kamu sudah masuk di lobby dungeon ini.");
    }
    if (lobby.players.length >= MAX_DUNGEON_PLAYERS) {
      throw new AppUserError(
        `Lobby dungeon sudah penuh (${String(MAX_DUNGEON_PLAYERS)}/${String(MAX_DUNGEON_PLAYERS)} pemain).`,
      );
    }

    await this.assertReadyForDungeon(groupJid, normUser, nowMs);
    lobby.players.push(normUser);
    return lobby;
  }

  cancelDungeonLobby(groupJid: string, actorJid: string, nowMs = Date.now()): void {
    this.sweepExpiredLobbies(nowMs);
    const lobby = this.dungeonLobbies.get(groupJid);
    if (!lobby) {
      throw new AppUserError("Tidak ada lobby dungeon yang aktif di grup ini.");
    }

    const normActor = normalizeUserJid(actorJid);
    if (lobby.hostJid !== normActor) {
      const idx = lobby.players.indexOf(normActor);
      if (idx > 0) {
        lobby.players.splice(idx, 1);
        return;
      }
      throw new AppUserError("Hanya pembuat lobby yang bisa membatalkan dungeon.");
    }

    this.dungeonLobbies.delete(groupJid);
  }

  async startDungeonRaid(
    groupJid: string,
    actorJid: string,
    now: Date = new Date(),
  ): Promise<DungeonRunResult> {
    const nowMs = now.getTime();
    this.sweepExpiredLobbies(nowMs);
    const lobby = this.dungeonLobbies.get(groupJid);
    if (!lobby) {
      throw new AppUserError("Belum ada lobby dungeon! Ketik *.dungeon* untuk membuat lobby.");
    }

    const normActor = normalizeUserJid(actorJid);
    if (lobby.hostJid !== normActor) {
      throw new AppUserError("Hanya host pembuat lobby yang bisa menjalankan *.dungeon mulai*.");
    }

    this.dungeonLobbies.delete(groupJid);
    const baseBossName =
      DUNGEON_BOSSES[this.random.intBetween(0, DUNGEON_BOSSES.length - 1)] ?? DUNGEON_BOSSES[0];
    const teamSize = lobby.players.length;
    const baseLootEach = BigInt(this.random.intBetween(5_000_000, 8_500_000));
    const teamBonusBasis = BigInt(100 + (teamSize - 1) * 16);
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      const loaded: {
        profile: GroupMemberProfile;
        state: ReturnType<typeof parseRpgState>;
        execCrit: boolean;
      }[] = [];
      let baseTeamPower = 0;
      let teamPower = 0;

      for (const jid of lobby.players) {
        const profile = await this.profileRepo.findOrCreate(groupJid, jid, tx);
        const state = parseRpgState(profile.rpgState);
        const basePower = calculatePlayerCombatPower(profile.level, state);
        const swActive = state.tools.sword.level > 0 && state.tools.sword.durability > 0;
        const armActive = state.tools.armor.level > 0 && state.tools.armor.durability > 0;
        const swEnchant = swActive ? state.tools.sword.enchant : null;
        const armEnchant = armActive ? state.tools.armor.enchant : null;
        const slayerPct =
          swEnchant?.id === "boss_slayer" ? ENCHANT_BOSS_SLAYER_PCT[swEnchant.tier] : 0;
        const thornsPct =
          armEnchant?.id === "thorns" ? ENCHANT_THORNS_BOSS_DMG_PCT[armEnchant.tier] : 0;
        const execCritChance =
          swEnchant?.id === "executioner" ? ENCHANT_EXECUTIONER_CRIT[swEnchant.tier] : 0;
        const execCrit = execCritChance > 0 && this.random.chance(execCritChance);
        const memberPower = Math.round(
          basePower * (1 + (slayerPct + thornsPct) / 100) * (execCrit ? 1.2 : 1),
        );
        const bonusRoll = this.random.intBetween(8, 28);
        baseTeamPower += basePower + bonusRoll;
        teamPower += memberPower + bonusRoll;
        loaded.push({ profile, state, execCrit });
      }

      // Skala boss dungeon wajib setara total teamPower; Berserk memakai power dasar (92%-112%)
      // sehingga Enchant & Pet Stage 4-5 mampu menembus Berserk untuk 2x loot, Guaranteed Mythic Crate & Material!
      const berserk = this.random.chance(0.2);
      const bossName = berserk ? `${baseBossName} [BERSERK]` : baseBossName;
      const bossMinPower = berserk
        ? Math.max(145, Math.round(baseTeamPower * 0.92))
        : Math.max(90, Math.round(teamPower * 0.7));
      const bossMaxPower = berserk
        ? Math.max(195, Math.round(baseTeamPower * 1.12))
        : Math.max(130, Math.round(teamPower * 0.99));
      const bossPower = this.random.intBetween(bossMinPower, bossMaxPower);
      const effectiveBossPower = Math.max(100, Math.round(bossPower / Math.max(1, teamSize)));
      const powerBonusPct = computeDungeonPowerBonusPct(effectiveBossPower);
      const won = teamPower >= bossPower;
      const members: DungeonRunResult["members"] = [];

      for (const { profile, state, execCrit } of loaded) {
        const featured = getFeaturedPet(state);
        const dungeonPets = resolveDungeonPetSynergy(state);
        const petMitFactor = Math.max(
          0.55,
          1 - (dungeonPets.griffinMitPct + dungeonPets.phonixMitPct) / 100,
        );
        const hpLost = computeBossHpDamage(
          won ? 28 : berserk ? 60 : 50,
          state,
          won ? 12 : 24,
          petMitFactor,
        );
        const rawHpAfter = Math.max(0, state.hp - hpLost);
        const fatalGuard = resolveFatalHpSurvival(rawHpAfter, won, state, (c) =>
          this.random.chance(c),
        );
        const swActive = state.tools.sword.level > 0 && state.tools.sword.durability > 0;
        const vampiricHeal =
          won && fatalGuard.hpAfter > 0 && swActive && state.tools.sword.enchant?.id === "vampiric"
            ? ENCHANT_VAMPIRIC_HEAL[state.tools.sword.enchant.tier]
            : 0;
        const hpAfter =
          vampiricHeal > 0
            ? Math.min(MAX_PLAYER_HP, fatalGuard.hpAfter + vampiricHeal)
            : fatalGuard.hpAfter;

        const maxGearLv = Math.max(
          swActive ? state.tools.sword.level : 0,
          state.tools.armor.durability > 0 ? state.tools.armor.level : 0,
        );
        const wearDelta = computeGearDurabilityWear(
          maxGearLv,
          5,
          featured,
          this.random.chance(0.35),
        );
        let nextState = withUpdatedCooldown(withHp(state, hpAfter), "dungeon", nowMs);
        nextState = withToolsDurabilityDelta(nextState, { sword: wearDelta, armor: wearDelta });

        let moneyGained = 0n;
        let xpGained = applyGroupXpEvent(groupJid, applyPhonixActiveXpBonus(60, state), nowMs);
        let crateGained: CrateType | null = null;
        const itemsGained: Record<string, number> = {};

        if (won) {
          const berserkMultBasis = berserk ? 200n : 100n;
          const execMoneyPct = execCrit ? ENCHANT_EXECUTIONER_MONEY_PCT : 0;

          const boosted =
            (baseLootEach *
              teamBonusBasis *
              berserkMultBasis *
              BigInt(100 + powerBonusPct) *
              BigInt(100 + dungeonPets.kyubiMoneyPct + execMoneyPct)) /
            100_000_000n;
          moneyGained = clampMoneyCredit(
            profile.moneyBalance,
            applyPrestigeMoneyBoost(scaleMoneyByLevel(boosted, profile.level), state.prestige),
          );

          const rawBaseXp = 450 + teamSize * 80 + Math.min(1_200, Math.round(effectiveBossPower * 0.25));
          const berserkXpMult = berserk ? 1.75 : 1;
          const baseDungeonXp = Math.round(
            (rawBaseXp * berserkXpMult * (100 + dungeonPets.phonixXpPct)) / 100,
          );
          xpGained = applyGroupXpEvent(
            groupJid,
            applyPrestigeXpBoost(
              isFlashWeatherActive(groupJid, "boss_frenzy", nowMs)
                ? Math.round(baseDungeonXp * 1.35)
                : baseDungeonXp,
              state.prestige,
            ),
            nowMs,
          );

          const crateChance = berserk
            ? 1
            : Math.min(0.92, (0.45 + dungeonPets.kucingDropBonus) * (execCrit ? 1.65 : 1));
          if (this.random.chance(crateChance)) {
            crateGained =
              berserk || teamSize >= 3 || effectiveBossPower >= 2_000 ? "mythic" : "uncommon";
            nextState = withCrateDelta(nextState, crateGained, 1);
          }

          itemsGained.emas =
            (berserk ? this.random.intBetween(3, 5) : this.random.intBetween(1, 2)) +
            (effectiveBossPower >= 1_500 ? 1 : 0) +
            (effectiveBossPower >= 3_200 ? 1 : 0);

          if (berserk) {
            itemsGained.berlian =
              effectiveBossPower >= 1_500
                ? this.random.intBetween(2, 3)
                : this.random.intBetween(1, 2);
          } else if (effectiveBossPower >= 3_000) {
            itemsGained.berlian = this.random.intBetween(1, 2);
          } else if (
            effectiveBossPower >= 1_500 ||
            this.random.chance(
              Math.min(0.75, 0.3 + dungeonPets.kucingDropBonus + dungeonPets.nagaMaterialBonusChance),
            )
          ) {
            itemsGained.berlian = 1;
          }

          const ramuanChance = Math.min(
            0.85,
            (berserk ? 0.45 : 0.2) + dungeonPets.kucingDropBonus,
          );
          if (this.random.chance(ramuanChance)) {
            itemsGained.ramuanpet = berserk && effectiveBossPower >= 2_500 ? 2 : 1;
          }

          const batuChance = Math.min(
            0.7,
            (berserk ? 0.3 : effectiveBossPower >= 1_500 ? 0.14 : 0.05) +
              dungeonPets.nagaMaterialBonusChance * 0.5,
          );
          if (this.random.chance(batuChance)) {
            itemsGained.batutempa = 1;
          }

          nextState = withItemsDelta(nextState, itemsGained);
        }

        const updated = await tx.groupMemberProfile.update({
          where: { id: profile.id },
          data: {
            ...(moneyGained > 0n
              ? {
                  moneyBalance: { increment: moneyGained },
                  totalMoneyEarned: { increment: moneyGained },
                }
              : {}),
            experience: { increment: xpGained },
            rpgState: serializeRpgState(nextState),
          },
        });

        if (moneyGained > 0n) {
          await this.txRepo.create(
            {
              profileId: profile.id,
              groupJid,
              userJid: profile.userJid,
              asset: MemberTransactionAsset.MONEY,
              type: MemberTransactionType.RPG_EARN,
              amount: moneyGained,
              balanceBefore: profile.moneyBalance,
              balanceAfter: updated.moneyBalance,
              correlationId,
              note: berserk ? "dungeon_berserk_clear" : "dungeon_clear",
            },
            tx,
          );
        }

        members.push({
          userJid: profile.userJid,
          moneyGained,
          xpGained,
          hpLost,
          hpAfter,
          crateGained,
          itemsGained,
        });
      }

      return {
        bossName,
        berserk,
        won,
        teamPower,
        bossPower,
        members,
      };
    });
  }

  // ---- 3. .serang @user (alias .membunuh) dengan Proteksi UGD 15 Menit ----

  async attackPlayer(
    groupJid: string,
    attackerJid: string,
    targetJid: string,
    now: Date = new Date(),
  ): Promise<AttackPlayerResult> {
    const normAttacker = normalizeUserJid(attackerJid);
    const normTarget = normalizeUserJid(targetJid);
    if (!normAttacker || !normTarget || normAttacker === normTarget) {
      throw new AppUserError("Tidak bisa menyerang diri sendiri!");
    }

    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();
    const stealPercent = this.random.intBetween(10, 20);
    const attackerRoll = this.random.intBetween(1, 40);
    const defenderRoll = this.random.intBetween(1, 35);

    return this.db.$transaction(async (tx) => {
      const attacker = await this.profileRepo.findOrCreate(groupJid, normAttacker, tx);
      const target = await this.profileRepo.findByGroupAndUser(groupJid, normTarget, tx);

      const attackerState = parseRpgState(attacker.rpgState);
      const attackerUgd = getRemainingUgdMs(attackerState, nowMs);
      if (attackerUgd > 0) {
        throw new AppUserError(
          `Kamu sedang dirawat di UGD! Pulih dalam *${formatRemainingDuration(attackerUgd)}*.`,
        );
      }

      if (attackerState.hp < 20) {
        throw new AppUserError(
          `HP kamu kritis (${String(attackerState.hp)}/100)! Ketik *.heal* dulu sebelum menyerang.`,
        );
      }

      const cdRem = getRemainingCooldownMs(attackerState, "serang", ATTACK_COOLDOWN_MS, nowMs);
      if (cdRem > 0) {
        throw new AppUserError(
          `Senjatamu masih dingin. Bisa .serang lagi dalam *${formatRemainingDuration(cdRem)}*.`,
        );
      }

      if (!target) {
        throw new AppUserError("Target belum punya profil RPG di grup ini.");
      }

      const targetState = parseRpgState(target.rpgState);
      const targetUgd = getRemainingUgdMs(targetState, nowMs);
      if (targetUgd > 0) {
        throw new AppUserError(
          `Target sedang dirawat di UGD (kebal serangan anti-bully selama *${formatRemainingDuration(targetUgd)}* lagi)!`,
        );
      }

      if (target.moneyBalance < ATTACK_MIN_TARGET_WALLET) {
        throw new AppUserError(
          `Dompet target tipis (< ${formatRupiah(ATTACK_MIN_TARGET_WALLET)}). Cari sultan lain yang bawa uang tunai!`,
        );
      }

      if (isInsuranceActive(targetState, "brankas", nowMs)) {
        throw new AppUserError(
          "Target sedang dilindungi *Asuransi Brankas Anti-Maling*! Serangan dibatalkan.",
        );
      }

      const effectiveAttackerSword =
        attackerState.tools.sword.durability > 0 ? attackerState.tools.sword.level : 0;
      const effectiveTargetArmor =
        targetState.tools.armor.durability > 0 ? targetState.tools.armor.level : 0;
      const swordPowerBonus =
        Math.min(10, effectiveAttackerSword) * 18 +
        Math.max(0, Math.min(10, effectiveAttackerSword - 10)) * 14 +
        Math.max(0, effectiveAttackerSword - 20) * 10;
      const armorPowerBonus =
        Math.min(10, effectiveTargetArmor) * 20 +
        Math.max(0, Math.min(10, effectiveTargetArmor - 10)) * 15 +
        Math.max(0, effectiveTargetArmor - 20) * 10;
      const fortressPvpMult = getArmorFortressPvpMult(targetState);
      const attackerPower =
        Math.min(40, Math.max(1, attacker.level)) * 4 +
        swordPowerBonus +
        attackerState.skills.str +
        attackerRoll;
      const defenderPower =
        Math.min(40, Math.max(1, target.level)) * 4 +
        Math.round(armorPowerBonus * fortressPvpMult) +
        defenderRoll;

      let nextAttackerState = withUpdatedCooldown(attackerState, "serang", nowMs);
      if (nextAttackerState.tools.sword.level > 0) {
        nextAttackerState = withToolsDurabilityDelta(nextAttackerState, { sword: -5 });
      }

      const targetArmorEnchant =
        effectiveTargetArmor > 0 ? targetState.tools.armor.enchant : null;
      const thornsReflectPct =
        targetArmorEnchant?.id === "thorns" ? ENCHANT_THORNS_PCT[targetArmorEnchant.tier] : 0;

      if (attackerPower < defenderPower) {
        // Serangan gagal, kena counter damage (+ pantulan Thorns jika armor target bertuah Thorns)
        const baseCounter = 20;
        const thornsExtraHp = thornsReflectPct > 0 ? Math.round((baseCounter * thornsReflectPct) / 100) : 0;
        const attackerHpAfter = Math.max(0, attackerState.hp - (baseCounter + thornsExtraHp));
        nextAttackerState = withHp(nextAttackerState, attackerHpAfter);

        await tx.groupMemberProfile.update({
          where: { id: attacker.id },
          data: {
            experience: { increment: applyGroupXpEvent(groupJid, 20, nowMs) },
            rpgState: serializeRpgState(nextAttackerState),
          },
        });

        return {
          success: false,
          attackerJid: normAttacker,
          targetJid: normTarget,
          attackerPower,
          defenderPower,
          damageDealt: 0,
          targetHpAfter: targetState.hp,
          attackerHpAfter,
          sentToUgd: false,
          ugdMinutes: 0,
          moneyLooted: 0n,
          attackerMoney: attacker.moneyBalance,
          targetMoney: target.moneyBalance,
        };
      }

      // Serangan tembus!
      const damageDealt = Math.max(
        15,
        35 + attackerState.tools.sword.level * 5 - targetState.tools.armor.level * 4,
      );
      if (thornsReflectPct > 0) {
        const reflectedHp = Math.max(3, Math.round((damageDealt * thornsReflectPct) / 100));
        nextAttackerState = withHp(
          nextAttackerState,
          Math.max(1, nextAttackerState.hp - reflectedHp),
        );
      }
      const rawTargetHp = Math.max(0, targetState.hp - damageDealt);
      const sentToUgd = rawTargetHp === 0;
      const finalTargetHp = sentToUgd ? UGD_STABILIZED_HP : rawTargetHp;

      let nextTargetState = withHp(targetState, finalTargetHp);
      if (sentToUgd) {
        nextTargetState = withUgdUntil(nextTargetState, nowMs + UGD_DURATION_MS);
      }

      const rawLoot = percentOfBigInt(target.moneyBalance, stealPercent);
      const moneyLooted = maxBigInt(
        100_000n,
        minBigInt(ATTACK_MAX_LOOT, rawLoot, target.moneyBalance),
      );
      const creditAttacker = clampMoneyCredit(attacker.moneyBalance, moneyLooted);

      const debitRes = await tx.groupMemberProfile.updateMany({
        where: { id: target.id, moneyBalance: { gte: moneyLooted } },
        data: {
          moneyBalance: { decrement: moneyLooted },
          rpgState: serializeRpgState(nextTargetState),
        },
      });
      if (debitRes.count === 0) {
        throw new AppUserError("Dompet target berubah saat diserang.");
      }

      const updatedTarget = await tx.groupMemberProfile.findUniqueOrThrow({
        where: { id: target.id },
      });
      const updatedAttacker = await tx.groupMemberProfile.update({
        where: { id: attacker.id },
        data: {
          moneyBalance: { increment: creditAttacker },
          totalMoneyEarned: { increment: creditAttacker },
          experience: { increment: applyGroupXpEvent(groupJid, 80, nowMs) },
          rpgState: serializeRpgState(nextAttackerState),
        },
      });

      await this.txRepo.create(
        {
          profileId: target.id,
          groupJid,
          userJid: normTarget,
          actorJid: normAttacker,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.ROB_DEBIT,
          amount: -moneyLooted,
          balanceBefore: target.moneyBalance,
          balanceAfter: updatedTarget.moneyBalance,
          correlationId,
          note: "pvp_serang_victim",
        },
        tx,
      );

      await this.txRepo.create(
        {
          profileId: attacker.id,
          groupJid,
          userJid: normAttacker,
          targetUserJid: normTarget,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.ROB_CREDIT,
          amount: creditAttacker,
          balanceBefore: attacker.moneyBalance,
          balanceAfter: updatedAttacker.moneyBalance,
          correlationId,
          note: "pvp_serang_attacker",
        },
        tx,
      );

      return {
        success: true,
        attackerJid: normAttacker,
        targetJid: normTarget,
        attackerPower,
        defenderPower,
        damageDealt,
        targetHpAfter: finalTargetHp,
        attackerHpAfter: nextAttackerState.hp,
        sentToUgd,
        ugdMinutes: sentToUgd ? 15 : 0,
        moneyLooted,
        attackerMoney: updatedAttacker.moneyBalance,
        targetMoney: updatedTarget.moneyBalance,
      };
    });
  }

  private async assertReadyForDungeon(
    groupJid: string,
    userJid: string,
    nowMs: number,
  ): Promise<void> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);
    const ugdRem = getRemainingUgdMs(state, nowMs);
    if (ugdRem > 0) {
      throw new AppUserError(
        `Kamu masih dirawat di UGD (*${formatRemainingDuration(ugdRem)}* lagi).`,
      );
    }
    if (state.hp < 20) {
      throw new AppUserError(
        `HP kamu terlalu rendah (${String(state.hp)}/100)! Pakai *.heal* dulu sebelum masuk dungeon.`,
      );
    }
    const cdRem = getRemainingCooldownMs(state, "dungeon", DUNGEON_COOLDOWN_MS, nowMs);
    if (cdRem > 0) {
      throw new AppUserError(
        `Stamina dungeon masih pulih. Tunggu *${formatRemainingDuration(cdRem)}* lagi.`,
      );
    }
  }

  private sweepExpiredLobbies(nowMs: number): void {
    for (const [key, lobby] of this.dungeonLobbies.entries()) {
      if (lobby.expiresAt <= nowMs) {
        this.dungeonLobbies.delete(key);
      }
    }
  }
}

export const rpgGroupInteractionService = new RpgGroupInteractionService();
