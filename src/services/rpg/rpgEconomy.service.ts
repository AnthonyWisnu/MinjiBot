import {
  MemberTransactionAsset,
  MemberTransactionType,
  type GroupMemberProfile,
  type TenantGroup,
} from "@prisma/client";

import { AppUserError } from "../../errors/appUserError";
import { roleGuard } from "../../guards/roleGuard";
import { GroupMemberProfileRepository } from "../../repositories/groupMemberProfile.repository";
import { GroupMemberTransactionRepository } from "../../repositories/groupMemberTransaction.repository";
import { prisma } from "../../repositories/prismaClient";
import { TenantGroupRepository } from "../../repositories/tenantGroup.repository";
import {
  absBigInt,
  clampMoneyCredit,
  formatRemainingDuration,
  formatRupiah,
  maxBigInt,
  MAX_SAFE_MONEY_BIGINT,
  minBigInt,
  percentOfBigInt,
  scaleMoneyByLevel,
} from "../../utils/currency";
import { normalizeUserJid } from "../../utils/jid";
import { applyGroupXpEvent } from "../group/groupXpEvent.cache";
import { isFlashWeatherActive } from "../group/groupFlashEvent.cache";
import { menfessService } from "../fun/menfess.service";
import { openRouterService } from "../ai/openRouter.service";
import { generateCorrelationId } from "../member/memberEconomy.service";
import { defaultRandom, type RandomProvider } from "../member/randomProvider";
import { msUntilNextWibMidnight, toWibDateKey } from "../../utils/wibDate";
import { rankProfilesByNetWorth, selectNonTop10NetWorthCandidates } from "./netWorth";
import { applyPrestigeMoneyBoost, applyPrestigeXpBoost } from "./careerPrestigeCatalog";
import {
  AI_COOLDOWN_MS,
  ARENA_COOLDOWN_MS,
  ATTACK_COOLDOWN_MS,
  BOUNTY_HUNT_COOLDOWN_MS,
  BUSINESS_COOLDOWN_MS,
  CAREER_SHIFT_COOLDOWN_MS,
  CLAN_BUFF_COOLDOWN_MS,
  DUNGEON_COOLDOWN_MS,
  INFINITE_RPG_COOLDOWNS_MS,
  MENFESS_COOLDOWN_MS,
  MONTHLY_COOLDOWN_MS,
  NPC_DATE_COOLDOWN_MS,
  NPC_ROLL_COOLDOWN_MS,
  PET_ARENA_COOLDOWN_MS,
  PET_EXPEDITION_DURATION_MS,
  PROPERTY_MIN_HARVEST_MS,
  RPG_COOLDOWNS_MS,
  SEDEKAH_COOLDOWN_MS,
  STARTUP_DIVIDEND_COOLDOWN_MS,
  STOCK_DIVIDEND_COOLDOWN_MS,
  WEEKLY_COOLDOWN_MS,
  WORLD_BOSS_ATTACK_COOLDOWN_MS,
} from "./cooldownCatalog";
import {
  applyPhonixActiveXpBonus,
  computeGearDurabilityWear,
  computeToolGatheringMoneyBonusPct,
  ENCHANT_ABUNDANT_EXTRA,
  ENCHANT_ABUNDANT_MONEY_PCT,
  ENCHANT_TREASURE_BONUS,
  ENCHANT_VEIN_BONUS,
  getPetDisplayName,
  PET_EXPEDITION_ZONE_MAP,
  PET_KUCING_CRATE_BONUS,
  PET_KYUBI_ACTIVE_MONEY_PCT,
  PET_NAGA_MINERAL_BONUS,
  resolveCorruptionPetSynergy,
  SHOP_ITEM_MAP,
} from "./rpgCatalog";
import {
  getFeaturedPet,
  getPrimaryNpcPartner,
  getRemainingCooldownMs,
  getRemainingJailMs,
  getRemainingUgdMs,
  isInsuranceActive,
  parseRpgState,
  serializeRpgState,
  withCrateDelta,
  withDeposito,
  withItemsDelta,
  withJailUntil,
  withToolsDurabilityDelta,
  withUpdatedCooldown,
  type CrateType,
} from "./rpgState";

export type RpgJobType = "mulung" | "kerja" | "ojek" | "nambang" | "berburu" | "mancing";

export { RPG_COOLDOWNS_MS };

export const DEFAULT_GROUP_TREASURY = 20_000_000_000_000n; // Rp 20 Triliun
export const CASINO_MIN_BET = 100_000n;
export const CASINO_MAX_BET = 15_000_000n;
export const MIN_TARGET_WALLET_FOR_ACTION = 500_000n;
export const MAX_TAX_PER_ACTION = 8_000_000n;
export const MAX_ROB_PER_ACTION = 10_000_000n;
export const MAX_ROB_FINE = 6_000_000n;
export const BANSOS_POVERTY_THRESHOLD = 3_000_000n;
export const BANSOS_POVERTY_BONUS = 600_000n;
export const TOP_WEALTH_TAX_MIN_PERCENT = 1;
export const TOP_WEALTH_TAX_MAX_PERCENT = 50;
export const TOP_WEALTH_TAX_MAX_TARGETS = 10;

interface JobDefinition {
  title: string;
  minLevel: number;
  minMoney: number;
  maxMoney: number;
  xp: number;
  rareChance: number;
  rareMinMoney: number;
  rareMaxMoney: number;
  rareXp: number;
  stories: readonly string[];
  rareStories: readonly string[];
}

const JOB_DEFINITIONS: Record<RpgJobType, JobDefinition> = {
  mulung: {
    title: "MULUNG",
    minLevel: 1,
    minMoney: 120_000,
    maxMoney: 350_000,
    xp: 40,
    rareChance: 0.08,
    rareMinMoney: 600_000,
    rareMaxMoney: 1_100_000,
    rareXp: 85,
    stories: [
      "Mengumpulkan kardus bekas dan botol plastik di gang belakang",
      "Menemukan tumpukan kaleng minuman sisa acara warga",
      "Menjual besi tua dan kabel bekas ke pengepul",
      "Memulung koran bekas dan botol kaca di pinggir pasar",
    ],
    rareStories: [
      "HOKI! Menemukan jam tangan antik di tumpukan barang bekas dan laku mahal",
      "JACKPOT MULUNG! Menemukan dompet tanpa pemilik berisi uang tunai utuh",
    ],
  },
  kerja: {
    title: "KERJA SERABUTAN",
    minLevel: 10,
    minMoney: 300_000,
    maxMoney: 850_000,
    xp: 90,
    rareChance: 0.1,
    rareMinMoney: 1_300_000,
    rareMaxMoney: 2_400_000,
    rareXp: 170,
    stories: [
      "Lembur memperbaiki bug server yang error jam 2 pagi",
      "Jadi barista kafe dan berhasil bikin latte art estetik",
      "Mengantar 40 paket COD tanpa satupun yang dibatalkan",
      "Bantu jaga warnet sambil nyambi edit desain poster",
      "Jadi tukang parkir minimarket pas jam gajian",
    ],
    rareStories: [
      "BONUS PROYEK! Klien puas berat dan langsung transfer uang tip dadakan",
      "PROMOSI KILAT! Bos lagi senang dan bagi-bagi bonus kinerja ekstra",
    ],
  },
  ojek: {
    title: "NGOJEK ONLINE",
    minLevel: 5,
    minMoney: 220_000,
    maxMoney: 650_000,
    xp: 65,
    rareChance: 0.1,
    rareMinMoney: 1_000_000,
    rareMaxMoney: 1_900_000,
    rareXp: 125,
    stories: [
      "Mengantar penumpang terburu-buru mengejar kereta pagi",
      "Dapat orderan makanan jarak jauh saat gerimis dengan ongkir tinggi",
      "Narik 5 penumpang berturut-turut tanpa kena macet",
      "Mengantar paket dokumen penting lintas kota dengan selamat",
    ],
    rareStories: [
      "PENUMPANG SULTAN! Dapat bintang 5 plus uang tip tebal berlipat",
      "ORDERAN VIP! Borong antar rombongan acara dan dibayar tunai dobel",
    ],
  },
  nambang: {
    title: "NAMBANG MINERAL",
    minLevel: 30,
    minMoney: 420_000,
    maxMoney: 1_350_000,
    xp: 180,
    rareChance: 0.12,
    rareMinMoney: 1_900_000,
    rareMaxMoney: 3_800_000,
    rareXp: 320,
    stories: [
      "Menambang bijih besi dan batu bara dari gua dalam",
      "Menemukan bongkahan tembaga dan perak berkualitas tinggi",
      "Menggali urat batu giok hijau di lereng bukit",
      "Mengangkut satu gerobak penuh kristal kuarsa murni",
    ],
    rareStories: [
      "RARE DROP: BERLIAN BIRU! Langsung dibeli kolektor dengan harga fantastis",
      "RARE DROP: BONGKAHAN EMAS 24 KARAT! Satu gua langsung heboh",
    ],
  },
  berburu: {
    title: "BERBURU DI HUTAN",
    minLevel: 22,
    minMoney: 400_000,
    maxMoney: 1_250_000,
    xp: 150,
    rareChance: 0.12,
    rareMinMoney: 1_700_000,
    rareMaxMoney: 3_400_000,
    rareXp: 270,
    stories: [
      "Berhasil menangkap rusa liar di pinggir lembah",
      "Memburu babi hutan besar dan menjual hasil buruan ke pasar",
      "Menangkap ayam hutan dan kelinci liar dengan perangkap jitu",
      "Menaklukkan serigala gunung yang meresahkan warga desa",
    ],
    rareStories: [
      "RARE CATCH: HARIMAU EMAS LEGENDARIS! Hadiah buruan tembus angka sultan",
      "RARE CATCH: TELUR NAGA LANGKA! Kolektor langsung bayar tunai tanpa nawar",
    ],
  },
  mancing: {
    title: "MANCING MANIA",
    minLevel: 16,
    minMoney: 350_000,
    maxMoney: 1_200_000,
    xp: 120,
    rareChance: 0.1,
    rareMinMoney: 2_000_000,
    rareMaxMoney: 4_000_000,
    rareXp: 230,
    stories: [
      "Strike ikan kakap merah besar di spot karang tengah",
      "Menarik ikan tuna sirip kuning seberat 18 kg",
      "Dapat 1 ember penuh lele jumbo dan gurame segar",
      "Memancing udang lobster segar di pinggir teluk",
    ],
    rareStories: [
      "MONSTER STRIKE: MEGALODON PURBA! Pelelangan ikan langsung pecah rekor",
      "GOLDEN CATCH: IKAN ARWANA SUPER RED! Langsung diborong juragan",
    ],
  },
};

const CORRUPTION_SUCCESS_STORIES = [
  "Berhasil mark-up anggaran pengadaan stiker resmi grup!",
  "Dana proyek renovasi deskripsi grup sukses dialihkan ke kantong pribadi!",
  "Tender fiktif pengadaan kuota admin lolos audit tanpa jejak!",
  "Menjual aset virtual fiktif atas nama kas negara grup!",
] as const;

const MEGA_CORRUPTION_SUCCESS_STORIES = [
  "MEGA PROYEK! Berhasil menggelembungkan anggaran pembangunan server fiktif grup!",
  "SKANDAL BESAR! Dana cadangan darurat grup sukses digelapkan lewat rekening bayangan!",
  "KAKAP! Proyek pengadaan satelit grup cair 100% langsung masuk dompet pribadi!",
] as const;

export interface JobRunResult {
  jobType: RpgJobType;
  title: string;
  story: string;
  isRare: boolean;
  moneyGained: bigint;
  xpGained: number;
  currentMoney: bigint;
}

export interface CorruptionResult {
  mega: boolean;
  success: boolean;
  story: string;
  amountDelta: bigint;
  xpGained: number;
  jailMinutes: number;
  crateGained?: CrateType | null;
  itemsGained?: { id: string; label: string; qty: number }[];
  perkNote?: string | null;
  lawyerDiscounted?: boolean;
  currentMoney: bigint;
  treasuryBalance: bigint;
}

export interface TaxResult {
  success: boolean;
  story: string;
  taxCollected: bigint;
  collectorShare: bigint;
  treasuryShare: bigint;
  collectorMoney: bigint;
  targetMoney: bigint;
  treasuryBalance: bigint;
}

export interface RobResult {
  success: boolean;
  story: string;
  amountMoved: bigint;
  treasuryShare: bigint;
  jailMinutes: number;
  thiefMoney: bigint;
  victimMoney: bigint;
}

export interface BansosResult {
  moneyGained: bigint;
  wasSkimmed: boolean;
  povertyBonus: boolean;
  currentMoney: bigint;
  treasuryBalance: bigint;
}

export interface CasinoResult {
  outcome: "win" | "jackpot" | "draw" | "lose";
  betAmount: bigint;
  netDelta: bigint;
  playerDice: [number, number];
  dealerDice: [number, number];
  xpGained: number;
  currentMoney: bigint;
}

export type CooldownCategory = "kerja" | "klaim" | "petualangan" | "kriminal" | "arena";

export interface CooldownEntry {
  key: string;
  label: string;
  category: CooldownCategory;
  durationMs: number;
  durationLabel?: string;
  remainingMs: number;
}

export interface CooldownSummary {
  jailedRemainingMs: number;
  ugdRemainingMs: number;
  expedition: {
    petLabel: string;
    zoneName: string;
    remainingMs: number;
    ready: boolean;
  } | null;
  farmSummary: {
    plantedCount: number;
    readyCount: number;
    nextReadyRemainingMs: number;
  } | null;
  entries: CooldownEntry[];
}

export interface TopWealthTaxMemberEntry {
  rank: number;
  userJid: string;
  wealthBefore: bigint;
  walletTax: bigint;
  bankTax: bigint;
  depositoTax: bigint;
  totalTax: bigint;
  wealthAfter: bigint;
}

export interface TopWealthTaxResult {
  groupJid: string;
  percent: number;
  taxedMembers: TopWealthTaxMemberEntry[];
  totalCollected: bigint;
  treasuryBalance: bigint;
}

interface RpgProfileStore {
  findOrCreate(groupJid: string, userJid: string, tx?: unknown): Promise<GroupMemberProfile>;
  findByGroupAndUser(
    groupJid: string,
    userJid: string,
    tx?: unknown,
  ): Promise<GroupMemberProfile | null>;
  listTopByWealth?(groupJid: string, limit?: number): Promise<GroupMemberProfile[]>;
  listAllByGroup?(groupJid: string): Promise<GroupMemberProfile[]>;
}

interface RpgTenantStore {
  findByTenantCode(tenantCode: string): Promise<TenantGroup | null>;
  findByGroupJid(groupJid: string): Promise<TenantGroup | null>;
}

interface RpgTxStore {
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

interface RpgTx {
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
  tenantGroup: {
    findUnique(args: { where: { groupJid: string } }): Promise<TenantGroup | null>;
    update(args: {
      where: { groupJid: string };
      data: Record<string, unknown>;
    }): Promise<TenantGroup>;
  };
}

interface RpgDb {
  $transaction<T>(fn: (tx: RpgTx) => Promise<T>): Promise<T>;
  tenantGroup: {
    findUnique(args: { where: { groupJid: string } }): Promise<TenantGroup | null>;
  };
}

export class RpgEconomyService {
  constructor(
    private readonly profileRepo: RpgProfileStore = new GroupMemberProfileRepository(),
    private readonly txRepo: RpgTxStore = new GroupMemberTransactionRepository(),
    private readonly random: RandomProvider = defaultRandom,
    private readonly db: RpgDb = prisma,
    private readonly tenantRepo: RpgTenantStore = new TenantGroupRepository(),
  ) {}

  async resolveTenantGroup(codeOrGroupJid: string): Promise<TenantGroup | null> {
    const trimmed = codeOrGroupJid.trim();
    if (!trimmed) return null;
    if (trimmed.endsWith("@g.us")) {
      return this.tenantRepo.findByGroupJid(trimmed);
    }
    return this.tenantRepo.findByTenantCode(trimmed.toUpperCase());
  }

  async collectTopWealthTax(
    groupJid: string,
    percent: number,
    actorJid: string,
  ): Promise<TopWealthTaxResult> {
    if (
      !Number.isInteger(percent) ||
      percent < TOP_WEALTH_TAX_MIN_PERCENT ||
      percent > TOP_WEALTH_TAX_MAX_PERCENT
    ) {
      throw new AppUserError(
        `Persentase pajak harus bilangan bulat antara ${String(TOP_WEALTH_TAX_MIN_PERCENT)}% sampai ${String(TOP_WEALTH_TAX_MAX_PERCENT)}%.`,
      );
    }

    const normActor = normalizeUserJid(actorJid);
    const now = new Date();
    let targets: GroupMemberProfile[];

    if (this.profileRepo.listAllByGroup) {
      const allProfiles = await this.profileRepo.listAllByGroup(groupJid);
      const ranked = rankProfilesByNetWorth(allProfiles, now);
      targets = ranked
        .filter((entry) => entry.breakdown.netWorth > 0n)
        .slice(0, TOP_WEALTH_TAX_MAX_TARGETS)
        .map((entry) => entry.profile);
    } else {
      const listTopFn = this.profileRepo.listTopByWealth?.bind(this.profileRepo);
      const rawCandidates = listTopFn
        ? await listTopFn(groupJid, TOP_WEALTH_TAX_MAX_TARGETS + 15)
        : [];
      targets = rawCandidates
        .filter((p) => !roleGuard.isSuperOwner(p.userJid) && p.moneyBalance + p.bankBalance > 0n)
        .slice(0, TOP_WEALTH_TAX_MAX_TARGETS);
    }

    if (targets.length === 0) {
      throw new AppUserError(
        "Belum ada member di Top 10 Net Worth grup ini yang memiliki saldo Dompet/ATM/Deposito untuk dipajaki.",
      );
    }

    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      const tenant = await tx.tenantGroup.findUnique({ where: { groupJid } });
      const currentTreasury = tenant?.treasuryBalance ?? DEFAULT_GROUP_TREASURY;
      const taxedMembers: TopWealthTaxMemberEntry[] = [];
      let totalCollected = 0n;

      for (const candidate of targets) {
        const fresh = await tx.groupMemberProfile.findUniqueOrThrow({
          where: { id: candidate.id },
        });
        const freshState = parseRpgState(fresh.rpgState);
        const depPrincipal = freshState.deposito ? BigInt(freshState.deposito.principal) : 0n;
        const walletTax = minBigInt(fresh.moneyBalance, percentOfBigInt(fresh.moneyBalance, percent));
        const bankTax = minBigInt(fresh.bankBalance, percentOfBigInt(fresh.bankBalance, percent));
        const depositoTax =
          depPrincipal > 0n ? minBigInt(depPrincipal, percentOfBigInt(depPrincipal, percent)) : 0n;
        const totalTax = walletTax + bankTax + depositoTax;
        if (totalTax <= 0n) {
          continue;
        }

        let nextState = freshState;
        if (depositoTax > 0n && freshState.deposito) {
          const nextDepPrincipal = depPrincipal - depositoTax;
          nextState =
            nextDepPrincipal > 0n
              ? withDeposito(freshState, {
                  ...freshState.deposito,
                  principal: nextDepPrincipal.toString(),
                })
              : withDeposito(freshState, null);
        }

        const debitRes = await tx.groupMemberProfile.updateMany({
          where: {
            id: fresh.id,
            ...(walletTax > 0n ? { moneyBalance: { gte: walletTax } } : {}),
            ...(bankTax > 0n ? { bankBalance: { gte: bankTax } } : {}),
          },
          data: {
            ...(walletTax > 0n ? { moneyBalance: { decrement: walletTax } } : {}),
            ...(bankTax > 0n ? { bankBalance: { decrement: bankTax } } : {}),
            ...(depositoTax > 0n ? { rpgState: serializeRpgState(nextState) } : {}),
          },
        });
        if (debitRes.count === 0) {
          continue;
        }

        const wealthBefore = fresh.moneyBalance + fresh.bankBalance + depPrincipal;
        const wealthAfter = wealthBefore - totalTax;

        await this.txRepo.create(
          {
            profileId: fresh.id,
            groupJid,
            userJid: fresh.userJid,
            actorJid: normActor,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.TAX_DEBIT,
            amount: -totalTax,
            balanceBefore: wealthBefore,
            balanceAfter: wealthAfter,
            correlationId,
            note: `top10_networth_tax_${String(percent)}pct`,
          },
          tx,
        );

        totalCollected += totalTax;
        taxedMembers.push({
          rank: taxedMembers.length + 1,
          userJid: fresh.userJid,
          wealthBefore,
          walletTax,
          bankTax,
          depositoTax,
          totalTax,
          wealthAfter,
        });
      }

      if (taxedMembers.length === 0) {
        throw new AppUserError("Tidak ada saldo yang cukup untuk dipotong pajak saat ini.");
      }

      const nextTreasury = minBigInt(MAX_SAFE_MONEY_BIGINT, currentTreasury + totalCollected);
      if (tenant && totalCollected > 0n) {
        await tx.tenantGroup.update({
          where: { groupJid },
          data: { treasuryBalance: nextTreasury },
        });
      }

      return {
        groupJid,
        percent,
        taxedMembers,
        totalCollected,
        treasuryBalance: nextTreasury,
      };
    });
  }

  async runJob(
    groupJid: string,
    userJid: string,
    jobType: RpgJobType,
    now: Date = new Date(),
  ): Promise<JobRunResult> {
    const def = JOB_DEFINITIONS[jobType];
    const cooldownMs = RPG_COOLDOWNS_MS[jobType] ?? 60 * 60 * 1000;
    const nowMs = now.getTime();
    const isRare = this.random.chance(def.rareChance);
    const baseMoney = BigInt(
      isRare
        ? this.random.intBetween(def.rareMinMoney, def.rareMaxMoney)
        : this.random.intBetween(def.minMoney, def.maxMoney),
    );
    const baseXp = isRare ? def.rareXp : def.xp;
    const storyPool = isRare ? def.rareStories : def.stories;
    const story = storyPool[this.random.intBetween(0, storyPool.length - 1)] ?? def.title;
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const jailRemaining = getRemainingJailMs(state, nowMs);
      if (jailRemaining > 0) {
        throw new AppUserError(
          `Kamu sedang ditahan di penjara (*${formatRemainingDuration(jailRemaining)}* lagi)! Tunggu bebas atau ketik *.tebuspenjara*.`,
        );
      }
      const playerLevel = Math.max(1, profile.level);
      if (playerLevel < def.minLevel) {
        throw new AppUserError(
          `Pekerjaan *${def.title}* (\`.${jobType}\`) membutuhkan minimal *Level ${String(def.minLevel)}* (levelmu saat ini Lv.${String(playerLevel)}).\nNaikkan lewat *.levelup* atau kerjakan *.mulung* (Min Lv.1)!`,
        );
      }
      const remaining = getRemainingCooldownMs(state, jobType, cooldownMs, nowMs);
      if (remaining > 0) {
        throw new AppUserError(
          `Kamu baru saja ${jobType}. Istirahat dulu *${formatRemainingDuration(remaining)}* lagi.`,
        );
      }

      const featured = getFeaturedPet(state);
      const isActiveGatherOrHunt =
        jobType === "nambang" || jobType === "mancing" || jobType === "berburu";
      const kyubiActivePct =
        isActiveGatherOrHunt && featured?.id === "kyubi" && featured.stage > 0
          ? PET_KYUBI_ACTIVE_MONEY_PCT[featured.stage]
          : 0;
      const pickActive =
        state.tools.pickaxe.durability > 0 && state.tools.pickaxe.level > 0;
      const rodActive =
        state.tools.fishingrod.durability > 0 && state.tools.fishingrod.level > 0;

      let gearMoneyPct = 0;
      if (jobType === "nambang" && pickActive) {
        gearMoneyPct = computeToolGatheringMoneyBonusPct(state.tools.pickaxe.level);
      } else if (jobType === "mancing" && rodActive) {
        gearMoneyPct = computeToolGatheringMoneyBonusPct(state.tools.fishingrod.level);
        if (state.tools.fishingrod.enchant?.id === "abundant_harvest") {
          gearMoneyPct += ENCHANT_ABUNDANT_MONEY_PCT[state.tools.fishingrod.enchant.tier];
        }
      }

      const totalMoneyMultPct = BigInt(100 + gearMoneyPct + kyubiActivePct);
      const scaledMoney = applyPrestigeMoneyBoost(
        scaleMoneyByLevel((baseMoney * totalMoneyMultPct) / 100n, profile.level),
        state.prestige,
      );
      const moneyGained = clampMoneyCredit(profile.moneyBalance, scaledMoney);
      const xpGained = applyPrestigeXpBoost(
        applyPhonixActiveXpBonus(applyGroupXpEvent(groupJid, baseXp, nowMs), state),
        state.prestige,
      );
      let nextState = withUpdatedCooldown(state, jobType, nowMs);
      let finalStory = story;
      if (kyubiActivePct > 0) {
        finalStory += ` (🦊 Kyubi +${String(kyubiActivePct)}% Cuan)`;
      }

      if (jobType === "nambang") {
        if (pickActive) {
          const pickLv = state.tools.pickaxe.level;
          const pickEnchant = state.tools.pickaxe.enchant;
          const nagaMineralBonus =
            featured?.id === "naga" && featured.stage > 0
              ? PET_NAGA_MINERAL_BONUS[featured.stage] * 0.025
              : 0;
          const pickEmasChance = Math.min(0.6, Math.max(0, (pickLv - 8) * 0.025) + nagaMineralBonus);
          if (pickEmasChance > 0 && this.random.chance(pickEmasChance)) {
            nextState = withItemsDelta(nextState, { emas: 1 });
            finalStory += " (⛏️ Pickaxe: +1 emas)";
          }
          const pickDiamondChance = Math.min(
            0.35,
            (pickLv >= 18 ? 0.04 + (pickLv - 18) * 0.015 : 0) + nagaMineralBonus * 0.4,
          );
          if (pickDiamondChance > 0 && this.random.chance(pickDiamondChance)) {
            nextState = withItemsDelta(nextState, { berlian: 1 });
            finalStory += " (💎 +1 berlian!)";
          }
          if (pickEnchant?.id === "vein_seeker") {
            const chance = ENCHANT_VEIN_BONUS[pickEnchant.tier];
            if (chance > 0 && this.random.chance(chance)) {
              const getDiamond = this.random.chance(chance * 0.4);
              const dropKey = getDiamond ? "berlian" : "emas";
              nextState = withItemsDelta(nextState, { [dropKey]: 1 });
              finalStory += ` (⛏️ Vein Seeker: +1 ${dropKey}!)`;
            }
            if (
              (pickEnchant.tier === "epic" || pickEnchant.tier === "mythic") &&
              this.random.chance(pickEnchant.tier === "mythic" ? 0.06 : 0.03)
            ) {
              nextState = withItemsDelta(nextState, { batutempa: 1 });
              finalStory += " (🔥 Batu Tempa!)";
            }
          } else if (pickEnchant?.id === "sturdy") {
            const dblChance =
              pickEnchant.tier === "mythic" ? 0.35 : pickEnchant.tier === "epic" ? 0.22 : 0.12;
            if (this.random.chance(dblChance)) {
              nextState = withItemsDelta(nextState, { besi: 2, batu: 3 });
              finalStory += " (🔩 Unbreaking: +2 besi, +3 batu!)";
            }
          }
          const pickWear = computeGearDurabilityWear(
            pickLv,
            3,
            featured,
            this.random.chance(0.35),
          );
          nextState = withToolsDurabilityDelta(nextState, { pickaxe: pickWear });
        }
        if (featured?.id === "kucing" && featured.stage > 0) {
          if (this.random.chance(PET_KUCING_CRATE_BONUS[featured.stage] * 0.6)) {
            nextState = withCrateDelta(nextState, "common", 1);
            finalStory += " (🐱 Kucing: +1 Common Crate!)";
          }
        }
        if (isFlashWeatherActive(groupJid, "demam_emas", nowMs)) {
          const extraDiamond = this.random.chance(0.45) ? 1 : 0;
          nextState = withItemsDelta(nextState, {
            emas: 2,
            ...(extraDiamond > 0 ? { berlian: extraDiamond } : {}),
          });
          finalStory += ` (⛏️ Demam Emas: +2 emas${extraDiamond > 0 ? " +1 berlian" : ""}!)`;
        }
      } else if (jobType === "mancing" && rodActive) {
        const rodLv = state.tools.fishingrod.level;
        const rodEnchant = state.tools.fishingrod.enchant;
        const baseRodFish = 1 + Math.floor(rodLv / 10);
        nextState = withItemsDelta(nextState, { ikan: baseRodFish });
        if (rodLv >= 15 && this.random.chance(Math.min(0.45, 0.15 + (rodLv - 15) * 0.02))) {
          nextState = withItemsDelta(nextState, { makananpet: 1 });
          finalStory += " (🎣 Pancingan: +1 pakan pet!)";
        }
        if (rodEnchant?.id === "abundant_harvest") {
          const extraFish = ENCHANT_ABUNDANT_EXTRA[rodEnchant.tier];
          nextState = withItemsDelta(nextState, { ikan: extraFish });
          finalStory += ` (🌾 Abundant Harvest: +${String(extraFish)} ikan!)`;
        } else if (rodEnchant?.id === "treasure_catch") {
          const chance = ENCHANT_TREASURE_BONUS[rodEnchant.tier];
          if (chance > 0 && this.random.chance(chance)) {
            nextState = withCrateDelta(nextState, "common", 1);
            finalStory += " (🎁 Treasure Catch: +1 Common Crate!)";
          }
          if (
            (rodEnchant.tier === "epic" || rodEnchant.tier === "mythic") &&
            this.random.chance(rodEnchant.tier === "mythic" ? 0.14 : 0.07)
          ) {
            const alchDrop = this.random.chance(0.55) ? "ramuanpet" : "kapsulpet";
            nextState = withItemsDelta(nextState, { [alchDrop]: 1 });
            finalStory += ` (✨ Treasure Catch: +1 ${alchDrop}!)`;
          }
        }
        const rodWear = computeGearDurabilityWear(rodLv, 3, featured, this.random.chance(0.35));
        nextState = withToolsDurabilityDelta(nextState, { fishingrod: rodWear });
      } else if (jobType === "berburu") {
        const swordActive = state.tools.sword.durability > 0 && state.tools.sword.level > 0;
        const meatQty = this.random.intBetween(1, 2) + (isRare || (swordActive && state.tools.sword.level >= 10) ? 1 : 0);
        nextState = withItemsDelta(nextState, { daging: meatQty });
        finalStory += ` (🥩 Hasil Buruan: +${String(meatQty)} daging)`;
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
          note: jobType,
        },
        tx,
      );

      return {
        jobType,
        title: def.title,
        story: finalStory,
        isRare,
        moneyGained,
        xpGained,
        currentMoney: updated.moneyBalance,
      };
    });
  }

  async runCorruption(
    groupJid: string,
    userJid: string,
    mega: boolean,
    now: Date = new Date(),
  ): Promise<CorruptionResult> {
    const actionKey = mega ? "megakorupsi" : "korupsi";
    const cooldownMs = RPG_COOLDOWNS_MS[actionKey] ?? 15 * 60 * 1000;
    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const tenant = await tx.tenantGroup.findUnique({ where: { groupJid } });
      const currentTreasury = tenant?.treasuryBalance ?? DEFAULT_GROUP_TREASURY;
      const state = parseRpgState(profile.rpgState);

      const jailRemaining = getRemainingJailMs(state, nowMs);
      if (jailRemaining > 0) {
        throw new AppUserError(
          `Kamu sedang ditahan KPK grup! Bebas dalam *${formatRemainingDuration(jailRemaining)}*.`,
        );
      }

      const cooldownRemaining = getRemainingCooldownMs(state, actionKey, cooldownMs, nowMs);
      if (cooldownRemaining > 0) {
        throw new AppUserError(
          `Tunggu *${formatRemainingDuration(cooldownRemaining)}* lagi sebelum berani .${actionKey} lagi.`,
        );
      }

      // Peluang sukses lebih adil: +CHA (0.25%/pt) & +LUK (0.15%/pt) cap +12% + Sindikat Tim Pet (semua pet aktif)
      const skillBonusRate = Math.min(
        0.12,
        state.skills.cha * 0.0025 + state.skills.luk * 0.0015,
      );
      const synergy = resolveCorruptionPetSynergy(state);
      const baseSuccessRate = mega ? 0.55 : 0.65;
      const maxSuccessRate = mega ? 0.84 : 0.9;
      const effectiveSuccessRate = Math.min(
        maxSuccessRate,
        baseSuccessRate + skillBonusRate + synergy.successRateBonus,
      );
      const success = this.random.chance(effectiveSuccessRate);

      if (success) {
        const baseGain = BigInt(
          mega
            ? this.random.intBetween(14_000_000, 32_000_000)
            : this.random.intBetween(3_000_000, 7_500_000),
        );

        // Makin banyak pet & total evolusi -> makin tinggi peluang memicu Bonus Sindikat (tier +18%/+35%/+60%)
        let syndicateBonusPct = 0;
        let syndicateLabel: string | null = null;
        if (synergy.bonusTriggerChance > 0 && this.random.chance(synergy.bonusTriggerChance)) {
          if (synergy.tier3Chance > 0 && this.random.chance(synergy.tier3Chance)) {
            syndicateBonusPct = 60;
            syndicateLabel = "🔥 JACKPOT SINDIKAT +60%";
          } else if (synergy.tier2Chance > 0 && this.random.chance(synergy.tier2Chance)) {
            syndicateBonusPct = 35;
            syndicateLabel = "⚡ Markup Besar +35%";
          } else {
            syndicateBonusPct = 18;
            syndicateLabel = "🐾 Bonus Tim Pet +18%";
          }
        }

        const totalMoneyBonusPct = synergy.guaranteedMoneyPct + syndicateBonusPct;
        const gainWithPet =
          totalMoneyBonusPct > 0
            ? (baseGain * BigInt(100 + totalMoneyBonusPct)) / 100n
            : baseGain;
        const scaledGain = applyPrestigeMoneyBoost(
          scaleMoneyByLevel(gainWithPet, profile.level),
          state.prestige,
        );
        const moneyGained = clampMoneyCredit(profile.moneyBalance, scaledGain);

        const baseXp = applyGroupXpEvent(groupJid, mega ? 480 : 180, nowMs);
        const xpGained = applyPrestigeXpBoost(
          synergy.phonixXpPct > 0
            ? Math.round((baseXp * (100 + synergy.phonixXpPct)) / 100)
            : baseXp,
          state.prestige,
        );
        const treasuryDeduction = minBigInt(currentTreasury, moneyGained / 2n);
        const nextTreasury = maxBigInt(0n, currentTreasury - treasuryDeduction);
        let nextState = withUpdatedCooldown(state, actionKey, nowMs);

        const crateChance = Math.min(0.85, (mega ? 0.35 : 0.2) + synergy.totalCrateBonus);
        let crateGained: CrateType | null = null;
        if (this.random.chance(crateChance)) {
          crateGained = mega ? "mythic" : "common";
          nextState = withCrateDelta(nextState, crateGained, 1);
        }

        // Naga membongkar brankas tersembunyi untuk menjatuhkan Emas / Berlian gelap
        const itemsGained: { id: string; label: string; qty: number }[] = [];
        const itemDeltas: Record<string, number> = {};
        if (synergy.nagaOwned && this.random.chance(synergy.nagaEmasChance)) {
          const emasQty =
            synergy.nagaEmasMax > 1 ? this.random.intBetween(1, synergy.nagaEmasMax) : 1;
          itemDeltas.emas = emasQty;
          itemsGained.push({
            id: "emas",
            label: SHOP_ITEM_MAP.get("emas")?.label ?? "Bongkahan Emas",
            qty: emasQty,
          });
        }
        if (
          synergy.nagaOwned &&
          synergy.nagaBerlianChance > 0 &&
          this.random.chance(synergy.nagaBerlianChance)
        ) {
          itemDeltas.berlian = 1;
          itemsGained.push({
            id: "berlian",
            label: SHOP_ITEM_MAP.get("berlian")?.label ?? "Berlian",
            qty: 1,
          });
        }
        if (Object.keys(itemDeltas).length > 0) {
          nextState = withItemsDelta(nextState, itemDeltas);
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

        if (tenant) {
          await tx.tenantGroup.update({
            where: { groupJid },
            data: { treasuryBalance: nextTreasury },
          });
        }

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
            note: actionKey,
          },
          tx,
        );

        const pool = mega ? MEGA_CORRUPTION_SUCCESS_STORIES : CORRUPTION_SUCCESS_STORIES;
        const story = pool[this.random.intBetween(0, pool.length - 1)] ?? pool[0];
        const perkNotes: string[] = [];
        if (syndicateLabel) perkNotes.push(syndicateLabel);
        if (synergy.ownedCount > 0) {
          perkNotes.push(
            `🐾 Tim ${String(synergy.ownedCount)}/6 Pet (+${String(Math.round(synergy.successRateBonus * 100))}% Anti-OTT)`,
          );
        }
        if (synergy.kyubiMoneyPct > 0) perkNotes.push(`🦊 Kyubi +${String(synergy.kyubiMoneyPct)}%`);
        if (synergy.centaurMoneyPct > 0) {
          perkNotes.push(`🐴 Centaur +${String(synergy.centaurMoneyPct)}%`);
        }
        if (synergy.nagaMoneyPct > 0) perkNotes.push(`🐉 Naga +${String(synergy.nagaMoneyPct)}%`);
        if (synergy.phonixXpPct > 0) perkNotes.push(`🔥 Phonix +${String(synergy.phonixXpPct)}% XP`);
        if (synergy.kucingCrateBonus > 0) {
          perkNotes.push(
            `🐱 Kucing +${String(Math.round(synergy.kucingCrateBonus * 100))}% Crate`,
          );
        }
        if (skillBonusRate > 0) {
          perkNotes.push(`⚖️ CHA/LUK +${String(Math.round(skillBonusRate * 100))}% Rate`);
        }

        return {
          mega,
          success: true,
          story,
          amountDelta: moneyGained,
          xpGained,
          jailMinutes: 0,
          crateGained,
          itemsGained: itemsGained.length > 0 ? itemsGained : undefined,
          perkNote: perkNotes.length > 0 ? perkNotes.join(" · ") : null,
          currentMoney: updated.moneyBalance,
          treasuryBalance: nextTreasury,
        };
      }

      // Ketangkap OTT KPK: denda proporsional + Pengacara -35% + Griffin pengintai (-4%..-18%, max total diskon -55%)
      const finePercent = mega ? 18 : 12;
      const maxFine = mega ? 18_000_000n : 5_000_000n;
      const minFineFloor = mega ? 1_000_000n : 300_000n;
      const totalLiquid = profile.moneyBalance + profile.bankBalance;
      const baseFine =
        totalLiquid <= 0n
          ? 0n
          : maxBigInt(
              minBigInt(totalLiquid, minFineFloor),
              minBigInt(totalLiquid, maxFine, percentOfBigInt(totalLiquid, finePercent)),
            );
      const hasLawyer = isInsuranceActive(state, "pengacara", nowMs);
      const totalFineDiscountPct = Math.min(
        55,
        (hasLawyer ? 35 : 0) + synergy.griffinFineDiscountPct,
      );
      const rawFine =
        totalFineDiscountPct > 0
          ? (baseFine * BigInt(100 - totalFineDiscountPct)) / 100n
          : baseFine;
      const walletDebit = minBigInt(profile.moneyBalance, rawFine);
      const bankDebit = minBigInt(profile.bankBalance, rawFine - walletDebit);
      const fine = walletDebit + bankDebit;
      const baseJailMinutes = mega ? 20 : 8;
      const minJailMinutes = mega ? 12 : 4;
      const jailMinutes = Math.max(
        minJailMinutes,
        baseJailMinutes - synergy.centaurJailReductionMin,
      );
      const ottXpGained = 25 + synergy.phonixOttBonusXp;
      const nextTreasury = minBigInt(MAX_SAFE_MONEY_BIGINT, currentTreasury + fine);
      const nextState = withJailUntil(
        withUpdatedCooldown(state, actionKey, nowMs),
        nowMs + jailMinutes * 60 * 1000,
      );

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          ...(walletDebit > 0n ? { moneyBalance: { decrement: walletDebit } } : {}),
          ...(bankDebit > 0n ? { bankBalance: { decrement: bankDebit } } : {}),
          experience: { increment: ottXpGained },
          rpgState: serializeRpgState(nextState),
        },
      });

      if (tenant && fine > 0n) {
        await tx.tenantGroup.update({
          where: { groupJid },
          data: { treasuryBalance: nextTreasury },
        });
      }

      if (walletDebit > 0n) {
        await this.txRepo.create(
          {
            profileId: profile.id,
            groupJid,
            userJid,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.RPG_LOSS,
            amount: -walletDebit,
            balanceBefore: profile.moneyBalance,
            balanceAfter: updated.moneyBalance,
            correlationId,
            note: `${actionKey}_ott`,
          },
          tx,
        );
      }

      if (bankDebit > 0n) {
        await this.txRepo.create(
          {
            profileId: profile.id,
            groupJid,
            userJid,
            asset: MemberTransactionAsset.BANK,
            type: MemberTransactionType.RPG_LOSS,
            amount: -bankDebit,
            balanceBefore: profile.bankBalance,
            balanceAfter: updated.bankBalance,
            correlationId,
            note: `${actionKey}_ott_bank_autodebit`,
          },
          tx,
        );
      }

      const ottPerkNotes: string[] = [];
      if (synergy.griffinFineDiscountPct > 0) {
        ottPerkNotes.push(`🦅 Griffin -${String(synergy.griffinFineDiscountPct)}% Denda`);
      }
      if (synergy.centaurJailReductionMin > 0) {
        ottPerkNotes.push(`🐴 Centaur -${String(baseJailMinutes - jailMinutes)}m Tahanan`);
      }
      if (synergy.phonixOttBonusXp > 0) {
        ottPerkNotes.push(`🔥 Phonix +${String(synergy.phonixOttBonusXp)} XP`);
      }

      return {
        mega,
        success: false,
        story: mega
          ? "OTT KPK GRUP! Kamu tertangkap tangan bawa koper uang tunai dan langsung pakai rompi oranye!"
          : "KETANGKAP KPK! Bukti kuitansi palsumu bocor ke grup dan kamu langsung diciduk!",
        amountDelta: -fine,
        xpGained: ottXpGained,
        jailMinutes,
        perkNote: ottPerkNotes.length > 0 ? ottPerkNotes.join(" · ") : null,
        lawyerDiscounted: hasLawyer,
        currentMoney: updated.moneyBalance,
        treasuryBalance: nextTreasury,
      };
    });
  }

  async getGroupTreasury(groupJid: string): Promise<bigint> {
    const tenant = await this.db.tenantGroup.findUnique({ where: { groupJid } });
    return tenant?.treasuryBalance ?? DEFAULT_GROUP_TREASURY;
  }

  async collectTax(
    groupJid: string,
    collectorJid: string,
    targetJid: string,
    now: Date = new Date(),
  ): Promise<TaxResult> {
    const normCollector = normalizeUserJid(collectorJid);
    const normTarget = normalizeUserJid(targetJid);
    if (!normCollector || !normTarget || normCollector === normTarget) {
      throw new AppUserError("Tidak dapat memajaki diri sendiri.");
    }

    const cooldownMs = RPG_COOLDOWNS_MS.pajak ?? 30 * 60 * 1000;
    const nowMs = now.getTime();
    const success = this.random.chance(0.75);
    const taxPercent = this.random.intBetween(6, 12);
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      const collector = await this.profileRepo.findOrCreate(groupJid, normCollector, tx);
      const target = await this.profileRepo.findByGroupAndUser(groupJid, normTarget, tx);
      const tenant = await tx.tenantGroup.findUnique({ where: { groupJid } });
      const currentTreasury = tenant?.treasuryBalance ?? DEFAULT_GROUP_TREASURY;
      const collectorState = parseRpgState(collector.rpgState);

      const remaining = getRemainingCooldownMs(collectorState, "pajak", cooldownMs, nowMs);
      if (remaining > 0) {
        throw new AppUserError(
          `Petugas pajak sedang rehat. Kamu bisa narik .pajak lagi dalam *${formatRemainingDuration(remaining)}*.`,
        );
      }

      if (!target || target.moneyBalance < MIN_TARGET_WALLET_FOR_ACTION) {
        throw new AppUserError(
          `Target sedang melarat (dompet di bawah ${formatRupiah(MIN_TARGET_WALLET_FOR_ACTION)}). Kasihan, cari sultan lain!`,
        );
      }

      if (isInsuranceActive(parseRpgState(target.rpgState), "brankas", nowMs)) {
        throw new AppUserError(
          "Target sedang dilindungi *Asuransi Brankas Anti-Maling*! Tidak bisa dipajaki sementara.",
        );
      }

      const nextCollectorState = withUpdatedCooldown(collectorState, "pajak", nowMs);

      if (!success) {
        await tx.groupMemberProfile.update({
          where: { id: collector.id },
          data: { rpgState: serializeRpgState(nextCollectorState) },
        });
        return {
          success: false,
          story:
            "Target pura-pura lupa password dompet dan kabur ke luar negeri! Penagihan pajak gagal.",
          taxCollected: 0n,
          collectorShare: 0n,
          treasuryShare: 0n,
          collectorMoney: collector.moneyBalance,
          targetMoney: target.moneyBalance,
          treasuryBalance: currentTreasury,
        };
      }

      const rawTax = percentOfBigInt(target.moneyBalance, taxPercent);
      const taxCollected = maxBigInt(
        100_000n,
        minBigInt(MAX_TAX_PER_ACTION, rawTax, target.moneyBalance),
      );
      const collectorShare = clampMoneyCredit(
        collector.moneyBalance,
        percentOfBigInt(taxCollected, 40),
      );
      const treasuryShare = taxCollected - collectorShare;
      const nextTreasury = minBigInt(MAX_SAFE_MONEY_BIGINT, currentTreasury + treasuryShare);

      const debitRes = await tx.groupMemberProfile.updateMany({
        where: { id: target.id, moneyBalance: { gte: taxCollected } },
        data: { moneyBalance: { decrement: taxCollected } },
      });
      if (debitRes.count === 0) {
        throw new AppUserError("Dompet target keburu kosong saat dipajaki.");
      }

      const updatedTarget = await tx.groupMemberProfile.findUniqueOrThrow({
        where: { id: target.id },
      });
      const updatedCollector = await tx.groupMemberProfile.update({
        where: { id: collector.id },
        data: {
          moneyBalance: { increment: collectorShare },
          totalMoneyEarned: { increment: collectorShare },
          experience: { increment: 45 },
          rpgState: serializeRpgState(nextCollectorState),
        },
      });

      if (tenant) {
        await tx.tenantGroup.update({
          where: { groupJid },
          data: { treasuryBalance: nextTreasury },
        });
      }

      await this.txRepo.create(
        {
          profileId: target.id,
          groupJid,
          userJid: normTarget,
          actorJid: normCollector,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.TAX_DEBIT,
          amount: -taxCollected,
          balanceBefore: target.moneyBalance,
          balanceAfter: updatedTarget.moneyBalance,
          correlationId,
        },
        tx,
      );

      await this.txRepo.create(
        {
          profileId: collector.id,
          groupJid,
          userJid: normCollector,
          targetUserJid: normTarget,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.TAX_CREDIT,
          amount: collectorShare,
          balanceBefore: collector.moneyBalance,
          balanceAfter: updatedCollector.moneyBalance,
          correlationId,
        },
        tx,
      );

      return {
        success: true,
        story: `Berhasil menarik pajak kekayaan ${String(taxPercent)}% dari dompet target!`,
        taxCollected,
        collectorShare,
        treasuryShare,
        collectorMoney: updatedCollector.moneyBalance,
        targetMoney: updatedTarget.moneyBalance,
        treasuryBalance: nextTreasury,
      };
    });
  }

  async robMember(
    groupJid: string,
    thiefJid: string,
    victimJid: string,
    now: Date = new Date(),
  ): Promise<RobResult> {
    const normThief = normalizeUserJid(thiefJid);
    const normVictim = normalizeUserJid(victimJid);
    if (!normThief || !normVictim || normThief === normVictim) {
      throw new AppUserError("Masa mau maling dompet sendiri?");
    }

    const cooldownMs = RPG_COOLDOWNS_MS.maling ?? 20 * 60 * 1000;
    const nowMs = now.getTime();
    const success = this.random.chance(0.55);
    const stealPercent = this.random.intBetween(10, 25);
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      const thief = await this.profileRepo.findOrCreate(groupJid, normThief, tx);
      const victim = await this.profileRepo.findByGroupAndUser(groupJid, normVictim, tx);
      const tenant = await tx.tenantGroup.findUnique({ where: { groupJid } });
      const currentTreasury = tenant?.treasuryBalance ?? DEFAULT_GROUP_TREASURY;
      const thiefState = parseRpgState(thief.rpgState);

      const jailRemaining = getRemainingJailMs(thiefState, nowMs);
      if (jailRemaining > 0) {
        throw new AppUserError(
          `Kamu masih di dalam sel! Tunggu *${formatRemainingDuration(jailRemaining)}* lagi.`,
        );
      }

      const remaining = getRemainingCooldownMs(thiefState, "maling", cooldownMs, nowMs);
      if (remaining > 0) {
        throw new AppUserError(
          `Sabar, warga lagi waspada! Bisa .maling lagi dalam *${formatRemainingDuration(remaining)}*.`,
        );
      }

      if (!victim || victim.moneyBalance < MIN_TARGET_WALLET_FOR_ACTION) {
        throw new AppUserError(
          `Dompet target hampir kosong (< ${formatRupiah(MIN_TARGET_WALLET_FOR_ACTION)}). Kayaknya uangnya sudah aman di Bank!`,
        );
      }

      if (isInsuranceActive(parseRpgState(victim.rpgState), "brankas", nowMs)) {
        throw new AppUserError(
          "Brankas target sedang dilindungi *Asuransi Brankas Anti-Maling*! Aksi maling dibatalkan.",
        );
      }

      if (success) {
        const rawSteal = percentOfBigInt(victim.moneyBalance, stealPercent);
        const stolen = maxBigInt(
          100_000n,
          minBigInt(MAX_ROB_PER_ACTION, rawSteal, victim.moneyBalance),
        );
        const creditToThief = clampMoneyCredit(thief.moneyBalance, stolen);
        const nextThiefState = withUpdatedCooldown(thiefState, "maling", nowMs);

        const debitRes = await tx.groupMemberProfile.updateMany({
          where: { id: victim.id, moneyBalance: { gte: stolen } },
          data: { moneyBalance: { decrement: stolen } },
        });
        if (debitRes.count === 0) {
          throw new AppUserError("Target keburu menyelamatkan dompetnya ke Bank.");
        }

        const updatedVictim = await tx.groupMemberProfile.findUniqueOrThrow({
          where: { id: victim.id },
        });
        const updatedThief = await tx.groupMemberProfile.update({
          where: { id: thief.id },
          data: {
            moneyBalance: { increment: creditToThief },
            totalMoneyEarned: { increment: creditToThief },
            experience: { increment: 60 },
            rpgState: serializeRpgState(nextThiefState),
          },
        });

        await this.txRepo.create(
          {
            profileId: victim.id,
            groupJid,
            userJid: normVictim,
            actorJid: normThief,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.ROB_DEBIT,
            amount: -stolen,
            balanceBefore: victim.moneyBalance,
            balanceAfter: updatedVictim.moneyBalance,
            correlationId,
          },
          tx,
        );

        await this.txRepo.create(
          {
            profileId: thief.id,
            groupJid,
            userJid: normThief,
            targetUserJid: normVictim,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.ROB_CREDIT,
            amount: creditToThief,
            balanceBefore: thief.moneyBalance,
            balanceAfter: updatedThief.moneyBalance,
            correlationId,
          },
          tx,
        );

        return {
          success: true,
          story: `Aksi mulus! Berhasil menyikat ${String(stealPercent)}% isi dompet target tanpa ketahuan ronda!`,
          amountMoved: stolen,
          treasuryShare: 0n,
          jailMinutes: 0,
          thiefMoney: updatedThief.moneyBalance,
          victimMoney: updatedVictim.moneyBalance,
        };
      }

      // Gagal & ketangkap ronda warga (denda potong dompet, fallback ke ATM agar tak kebal via .atmall)
      const jailMinutes = 15;
      const thiefLiquid = thief.moneyBalance + thief.bankBalance;
      const fine = minBigInt(
        thiefLiquid,
        MAX_ROB_FINE,
        percentOfBigInt(thiefLiquid, 15),
      );
      const walletDebit = minBigInt(thief.moneyBalance, fine);
      const bankDebit = minBigInt(thief.bankBalance, fine - walletDebit);
      const victimCompensation = clampMoneyCredit(victim.moneyBalance, fine / 2n);
      const treasuryShare = fine - victimCompensation;
      const nextThiefState = withJailUntil(
        withUpdatedCooldown(thiefState, "maling", nowMs),
        nowMs + jailMinutes * 60 * 1000,
      );

      const updatedThief = await tx.groupMemberProfile.update({
        where: { id: thief.id },
        data: {
          ...(walletDebit > 0n ? { moneyBalance: { decrement: walletDebit } } : {}),
          ...(bankDebit > 0n ? { bankBalance: { decrement: bankDebit } } : {}),
          rpgState: serializeRpgState(nextThiefState),
        },
      });

      let updatedVictimMoney = victim.moneyBalance;
      if (victimCompensation > 0n) {
        const updatedVictim = await tx.groupMemberProfile.update({
          where: { id: victim.id },
          data: {
            moneyBalance: { increment: victimCompensation },
            totalMoneyEarned: { increment: victimCompensation },
          },
        });
        updatedVictimMoney = updatedVictim.moneyBalance;
      }

      if (tenant && treasuryShare > 0n) {
        await tx.tenantGroup.update({
          where: { groupJid },
          data: { treasuryBalance: minBigInt(MAX_SAFE_MONEY_BIGINT, currentTreasury + treasuryShare) },
        });
      }

      if (fine > 0n) {
        await this.txRepo.create(
          {
            profileId: thief.id,
            groupJid,
            userJid: normThief,
            targetUserJid: normVictim,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.RPG_LOSS,
            amount: -fine,
            balanceBefore: thief.moneyBalance,
            balanceAfter: updatedThief.moneyBalance,
            correlationId,
            note: "rob_caught",
          },
          tx,
        );
      }

      return {
        success: false,
        story:
          "KETANGKAP RONDA! Sendal ketinggalan di TKP, kamu diamankan hansip grup dan kena denda!",
        amountMoved: fine,
        treasuryShare,
        jailMinutes,
        thiefMoney: updatedThief.moneyBalance,
        victimMoney: updatedVictimMoney,
      };
    });
  }

  async claimBansos(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<BansosResult> {
    const cooldownMs = RPG_COOLDOWNS_MS.bansos ?? 18 * 60 * 60 * 1000;
    const nowMs = now.getTime();
    const todayWibInt = Number.parseInt(toWibDateKey(now).replace(/-/g, ""), 10);
    const normUser = normalizeUserJid(userJid);
    const baseAid = BigInt(this.random.intBetween(600_000, 2_400_000));
    const wasSkimmed = this.random.chance(0.15);
    const correlationId = generateCorrelationId();

    if (this.profileRepo.listAllByGroup) {
      const allProfiles = await this.profileRepo.listAllByGroup(groupJid);
      if (allProfiles.length > 0) {
        const { candidates, top10Jids } = selectNonTop10NetWorthCandidates(allProfiles, [], now);
        const callerEligible = candidates.some(
          (entry) => normalizeUserJid(entry.profile.userJid) === normUser,
        );
        if (!callerEligible && top10Jids.has(normUser) && candidates.length > 0) {
          throw new AppUserError(
            "Kamu masuk jajaran Top 10 Sultan Net Worth grup ini! Bansos harian Kas Negara diprioritaskan untuk warga di luar Top 10.",
          );
        }
      }
    }

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, normUser, tx);
      const tenant = await tx.tenantGroup.findUnique({ where: { groupJid } });
      const currentTreasury = tenant?.treasuryBalance ?? DEFAULT_GROUP_TREASURY;
      const state = parseRpgState(profile.rpgState);

      if ((state.cooldowns.bansos_day ?? 0) === todayWibInt) {
        const waitMs = msUntilNextWibMidnight(now);
        throw new AppUserError(
          `Kamu sudah ambil bansos hari ini! Reset berikutnya pukul 00:00 WIB (*${formatRemainingDuration(waitMs)}* lagi).`,
        );
      }

      const remaining = getRemainingCooldownMs(state, "bansos", cooldownMs, nowMs);
      if (remaining > 0) {
        throw new AppUserError(
          `Kamu sudah ambil bansos. Antre lagi dalam *${formatRemainingDuration(remaining)}*.`,
        );
      }

      const totalWealth = profile.moneyBalance + profile.bankBalance;
      const povertyBonus = totalWealth < BANSOS_POVERTY_THRESHOLD;
      const grossAid = baseAid + (povertyBonus ? BANSOS_POVERTY_BONUS : 0n);
      const netAid = wasSkimmed ? grossAid / 2n : grossAid;
      if (currentTreasury < netAid) {
        throw new AppUserError(
          `Saldo Kas Negara sedang tidak mencukupi (${formatRupiah(currentTreasury)}). Tunggu pemasukan pajak grup!`,
        );
      }
      const moneyGained = clampMoneyCredit(profile.moneyBalance, netAid);
      const treasuryUsed = minBigInt(currentTreasury, moneyGained);
      const nextTreasury = maxBigInt(0n, currentTreasury - treasuryUsed);
      const baseNext = withUpdatedCooldown(state, "bansos", nowMs);
      const nextState = {
        ...baseNext,
        cooldowns: { ...baseNext.cooldowns, bansos_day: todayWibInt },
      };

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          moneyBalance: { increment: moneyGained },
          totalMoneyEarned: { increment: moneyGained },
          experience: { increment: 25 },
          rpgState: serializeRpgState(nextState),
        },
      });

      if (tenant && treasuryUsed > 0n) {
        await tx.tenantGroup.update({
          where: { groupJid },
          data: { treasuryBalance: nextTreasury },
        });
      }

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid: normUser,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.BANSOS_REWARD,
          amount: moneyGained,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: "bansos_harian_kas_negara",
        },
        tx,
      );

      return {
        moneyGained,
        wasSkimmed,
        povertyBonus,
        currentMoney: updated.moneyBalance,
        treasuryBalance: nextTreasury,
      };
    });
  }

  async playCasino(
    groupJid: string,
    userJid: string,
    betInput: bigint | "all",
    now: Date = new Date(),
  ): Promise<CasinoResult> {
    const cooldownMs = RPG_COOLDOWNS_MS.casino ?? 10_000;
    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();

    const p1 = this.random.intBetween(1, 6);
    const p2 = this.random.intBetween(1, 6);
    const d1 = this.random.intBetween(1, 6);
    const d2 = this.random.intBetween(1, 6);
    const pTotal = p1 + p2;
    const dTotal = d1 + d2;

    return this.db.$transaction(async (tx) => {
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const tenant = await tx.tenantGroup.findUnique({ where: { groupJid } });
      const state = parseRpgState(profile.rpgState);

      const remaining = getRemainingCooldownMs(state, "casino", cooldownMs, nowMs);
      if (remaining > 0) {
        throw new AppUserError(
          `Tunggu *${formatRemainingDuration(remaining)}* sebelum taruhan casino berikutnya.`,
        );
      }

      const betAmount =
        betInput === "all" ? minBigInt(profile.moneyBalance, CASINO_MAX_BET) : betInput;

      if (betAmount < CASINO_MIN_BET || betAmount > CASINO_MAX_BET) {
        throw new AppUserError(
          `Taruhan casino antara ${formatRupiah(CASINO_MIN_BET)} sampai ${formatRupiah(CASINO_MAX_BET)}.`,
        );
      }

      if (profile.moneyBalance < betAmount) {
        throw new AppUserError(
          `Uang di dompet tidak cukup! Dompet kamu: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const nextState = withUpdatedCooldown(state, "casino", nowMs);
      let outcome: CasinoResult["outcome"];
      let netDelta = 0n;
      let xpGained = 10;

      if (pTotal > dTotal) {
        const isJackpot = p1 === 6 && p2 === 6;
        outcome = isJackpot ? "jackpot" : "win";
        const profit = isJackpot ? (betAmount * 3n) / 2n : betAmount;
        netDelta = clampMoneyCredit(profile.moneyBalance, profit);
        xpGained = isJackpot ? 75 : 35;
      } else if (pTotal === dTotal && dTotal < 8) {
        outcome = "draw";
        netDelta = 0n;
        xpGained = 10;
      } else {
        outcome = "lose";
        netDelta = -betAmount;
        xpGained = 10;
      }

      const xpGainedFinal = applyGroupXpEvent(groupJid, xpGained, nowMs);
      const updateData: Record<string, unknown> = {
        experience: { increment: xpGainedFinal },
        rpgState: serializeRpgState(nextState),
      };
      if (netDelta > 0n) {
        updateData.moneyBalance = { increment: netDelta };
        updateData.totalMoneyEarned = { increment: netDelta };
      } else if (netDelta < 0n) {
        updateData.moneyBalance = { decrement: absBigInt(netDelta) };
      }

      const debitCheck = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: betAmount } },
        data: updateData,
      });
      if (debitCheck.count === 0) {
        throw new AppUserError("Saldo dompet berubah saat memproses taruhan casino.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({
        where: { id: profile.id },
      });

      if (netDelta < 0n && tenant) {
        const houseTax = absBigInt(netDelta) / 2n;
        await tx.tenantGroup.update({
          where: { groupJid },
          data: {
            treasuryBalance: minBigInt(MAX_SAFE_MONEY_BIGINT, tenant.treasuryBalance + houseTax),
          },
        });
      }

      if (netDelta !== 0n) {
        await this.txRepo.create(
          {
            profileId: profile.id,
            groupJid,
            userJid,
            asset: MemberTransactionAsset.MONEY,
            type: netDelta > 0n ? MemberTransactionType.RPG_EARN : MemberTransactionType.RPG_LOSS,
            amount: netDelta,
            balanceBefore: profile.moneyBalance,
            balanceAfter: updated.moneyBalance,
            correlationId,
            note: `casino_${outcome}`,
          },
          tx,
        );
      }

      return {
        outcome,
        betAmount,
        netDelta,
        playerDice: [p1, p2],
        dealerDice: [d1, d2],
        xpGained: xpGainedFinal,
        currentMoney: updated.moneyBalance,
      };
    });
  }

  async getCooldownSummary(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
    externalRemainingMs?: Partial<Record<"menfess" | "ai", number>>,
  ): Promise<CooldownSummary> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);
    const nowMs = now.getTime();
    const todayWibKey = toWibDateKey(now);
    const todayWibInt = Number.parseInt(todayWibKey.replace(/-/g, ""), 10);
    const msUntilWibReset = msUntilNextWibMidnight(now);

    const timestampCooldownDefs: [string, string, CooldownCategory, number][] = [
      // 1. Kerja, Profesi & Bisnis
      ["mulung", ".mulung", "kerja", RPG_COOLDOWNS_MS.mulung ?? 60 * 60 * 1000],
      ["kerja", ".kerja", "kerja", RPG_COOLDOWNS_MS.kerja ?? 60 * 60 * 1000],
      ["ojek", ".ojek", "kerja", RPG_COOLDOWNS_MS.ojek ?? 60 * 60 * 1000],
      ["nambang", ".nambang", "kerja", RPG_COOLDOWNS_MS.nambang ?? 60 * 60 * 1000],
      ["berburu", ".berburu", "kerja", RPG_COOLDOWNS_MS.berburu ?? 60 * 60 * 1000],
      ["mancing", ".mancing", "kerja", RPG_COOLDOWNS_MS.mancing ?? 60 * 60 * 1000],
      ["bansos", ".bansos", "kerja", RPG_COOLDOWNS_MS.bansos ?? 18 * 60 * 60 * 1000],
      ["career_shift", ".shift", "kerja", CAREER_SHIFT_COOLDOWN_MS],
      ["berbisnis", ".berbisnis", "kerja", BUSINESS_COOLDOWN_MS],
      // 3. Petualangan, Boss & Geng
      ["adventure", ".adventure", "petualangan", INFINITE_RPG_COOLDOWNS_MS.adventure ?? 60 * 60 * 1000],
      ["fight_kucing", ".fightkucing", "petualangan", INFINITE_RPG_COOLDOWNS_MS.fight_kucing ?? 60 * 60 * 1000],
      ["fight_kyubi", ".fightkyubi", "petualangan", INFINITE_RPG_COOLDOWNS_MS.fight_kyubi ?? 60 * 60 * 1000],
      ["fight_centaur", ".fightcentaur", "petualangan", INFINITE_RPG_COOLDOWNS_MS.fight_centaur ?? 60 * 60 * 1000],
      ["fight_griffin", ".fightgriffin", "petualangan", INFINITE_RPG_COOLDOWNS_MS.fight_griffin ?? 60 * 60 * 1000],
      ["fight_naga", ".fightnaga", "petualangan", INFINITE_RPG_COOLDOWNS_MS.fight_naga ?? 60 * 60 * 1000],
      ["fight_phonix", ".fightphonix", "petualangan", INFINITE_RPG_COOLDOWNS_MS.fight_phonix ?? 60 * 60 * 1000],
      ["fight_titan", ".fighttitan", "petualangan", INFINITE_RPG_COOLDOWNS_MS.fight_titan ?? 2 * 60 * 60 * 1000],
      ["fight_monarch", ".fightmonarch", "petualangan", INFINITE_RPG_COOLDOWNS_MS.fight_monarch ?? 3 * 60 * 60 * 1000],
      ["fight_overlord", ".fightoverlord", "petualangan", INFINITE_RPG_COOLDOWNS_MS.fight_overlord ?? 4 * 60 * 60 * 1000],
      ["nebang", ".nebang", "petualangan", INFINITE_RPG_COOLDOWNS_MS.nebang ?? 60 * 60 * 1000],
      ["berkebon", ".berkebon", "petualangan", INFINITE_RPG_COOLDOWNS_MS.berkebon ?? 60 * 60 * 1000],
      ["dungeon", ".dungeon", "petualangan", DUNGEON_COOLDOWN_MS],
      ["worldboss_hit", ".serangboss", "petualangan", WORLD_BOSS_ATTACK_COOLDOWN_MS],
      ["sabungpet", ".sabungpet", "petualangan", PET_ARENA_COOLDOWN_MS],
      ["gengbuff", ".gengbuff", "petualangan", CLAN_BUFF_COOLDOWN_MS],
      // 4. Kriminal, PvP & Bounty
      ["korupsi", ".korupsi", "kriminal", RPG_COOLDOWNS_MS.korupsi ?? 90 * 60 * 1000],
      ["megakorupsi", ".megakorupsi", "kriminal", RPG_COOLDOWNS_MS.megakorupsi ?? 6 * 60 * 60 * 1000],
      ["pajak", ".pajak", "kriminal", RPG_COOLDOWNS_MS.pajak ?? 3 * 60 * 60 * 1000],
      ["maling", ".maling", "kriminal", RPG_COOLDOWNS_MS.maling ?? 2 * 60 * 60 * 1000],
      ["serang", ".serang", "kriminal", ATTACK_COOLDOWN_MS],
      ["bounty_hunt", ".burubounty", "kriminal", BOUNTY_HUNT_COOLDOWN_MS],
      // 5. Casino, Arena & Sosial
      ["casino", ".casino", "arena", RPG_COOLDOWNS_MS.casino ?? 30 * 1000],
      ["balap_kuda", ".balapkuda", "arena", ARENA_COOLDOWN_MS],
      ["balap_siput", ".balapsiput", "arena", ARENA_COOLDOWN_MS],
      ["aduayam", ".aduayam", "arena", ARENA_COOLDOWN_MS],
      ["tebakwarna", ".tebakwarna", "arena", ARENA_COOLDOWN_MS],
      ["sedekah", ".sedekah", "arena", SEDEKAH_COOLDOWN_MS],
      ["npc_cocok", ".cocoknpc", "arena", NPC_ROLL_COOLDOWN_MS],
    ];

    const entriesByKey = new Map<string, CooldownEntry>();
    for (const [key, label, category, durationMs] of timestampCooldownDefs) {
      let rem = getRemainingCooldownMs(state, key, durationMs, nowMs);
      if (key === "bansos" && (state.cooldowns.bansos_day ?? 0) === todayWibInt) {
        rem = Math.max(rem, msUntilWibReset);
      }
      entriesByKey.set(key, {
        key,
        label,
        category,
        durationMs,
        remainingMs: rem,
      });
    }

    // Startup Dividen
    const lastDividendAt = Math.max(
      state.cooldowns.startup_dividend ?? 0,
      state.startup?.lastDividendAt ?? 0,
    );
    const dividendElapsed = lastDividendAt > 0 ? Math.max(0, nowMs - lastDividendAt) : STARTUP_DIVIDEND_COOLDOWN_MS;
    const dividendRem =
      lastDividendAt > 0 && dividendElapsed < STARTUP_DIVIDEND_COOLDOWN_MS
        ? STARTUP_DIVIDEND_COOLDOWN_MS - dividendElapsed
        : 0;
    entriesByKey.set("startup_dividend", {
      key: "startup_dividend",
      label: ".dividen",
      category: "kerja",
      durationMs: STARTUP_DIVIDEND_COOLDOWN_MS,
      remainingMs: dividendRem,
    });

    // Dividen Saham Harian (Hold >= 24 jam)
    const lastStockDividendAt = Math.max(
      state.cooldowns.stock_dividend ?? 0,
      state.lastStockDividendAt,
    );
    const stockDivElapsed =
      lastStockDividendAt > 0 ? Math.max(0, nowMs - lastStockDividendAt) : STOCK_DIVIDEND_COOLDOWN_MS;
    const stockDivRem =
      lastStockDividendAt > 0 && stockDivElapsed < STOCK_DIVIDEND_COOLDOWN_MS
        ? STOCK_DIVIDEND_COOLDOWN_MS - stockDivElapsed
        : 0;
    entriesByKey.set("stock_dividend", {
      key: "stock_dividend",
      label: ".dividensaham",
      category: "kerja",
      durationMs: STOCK_DIVIDEND_COOLDOWN_MS,
      remainingMs: stockDivRem,
    });

    // Panen Properti
    const totalOwnedProperties = Object.values(state.properties).reduce((acc, qty) => acc + qty, 0);
    const lastHarvestAt =
      totalOwnedProperties > 0
        ? state.lastPropertyHarvestAt
        : Math.max(state.lastPropertyHarvestAt, state.cooldowns.panen ?? 0);
    const harvestElapsed = lastHarvestAt > 0 ? Math.max(0, nowMs - lastHarvestAt) : PROPERTY_MIN_HARVEST_MS;
    const harvestRem =
      totalOwnedProperties > 0 && lastHarvestAt > 0 && harvestElapsed < PROPERTY_MIN_HARVEST_MS
        ? PROPERTY_MIN_HARVEST_MS - harvestElapsed
        : 0;
    entriesByKey.set("panen", {
      key: "panen",
      label: ".panen",
      category: "kerja",
      durationMs: PROPERTY_MIN_HARVEST_MS,
      remainingMs: harvestRem,
    });

    // Klaim Harian & Periodik
    const dailyClaimedToday =
      profile.lastDailyClaimAt !== null && toWibDateKey(profile.lastDailyClaimAt) === todayWibKey;
    entriesByKey.set("daily", {
      key: "daily",
      label: ".daily",
      category: "klaim",
      durationMs: 24 * 60 * 60 * 1000,
      durationLabel: "Harian WIB",
      remainingMs: dailyClaimedToday ? msUntilWibReset : 0,
    });

    entriesByKey.set("gaji", {
      key: "gaji",
      label: ".gaji",
      category: "klaim",
      durationMs: 24 * 60 * 60 * 1000,
      durationLabel: "Harian WIB",
      remainingMs: state.lastSalaryDateKey === todayWibKey ? msUntilWibReset : 0,
    });

    entriesByKey.set("spin_day", {
      key: "spin_day",
      label: ".spin",
      category: "klaim",
      durationMs: 24 * 60 * 60 * 1000,
      durationLabel: "Harian WIB",
      remainingMs: (state.cooldowns.spin_day ?? 0) === todayWibInt ? msUntilWibReset : 0,
    });

    const weeklyElapsed =
      profile.lastWeeklyClaimAt !== null ? Math.max(0, nowMs - profile.lastWeeklyClaimAt.getTime()) : WEEKLY_COOLDOWN_MS;
    entriesByKey.set("weekly", {
      key: "weekly",
      label: ".weekly",
      category: "klaim",
      durationMs: WEEKLY_COOLDOWN_MS,
      remainingMs:
        profile.lastWeeklyClaimAt !== null && weeklyElapsed < WEEKLY_COOLDOWN_MS
          ? WEEKLY_COOLDOWN_MS - weeklyElapsed
          : 0,
    });

    const monthlyElapsed =
      profile.lastMonthlyClaimAt !== null
        ? Math.max(0, nowMs - profile.lastMonthlyClaimAt.getTime())
        : MONTHLY_COOLDOWN_MS;
    entriesByKey.set("monthly", {
      key: "monthly",
      label: ".monthly",
      category: "klaim",
      durationMs: MONTHLY_COOLDOWN_MS,
      remainingMs:
        profile.lastMonthlyClaimAt !== null && monthlyElapsed < MONTHLY_COOLDOWN_MS
          ? MONTHLY_COOLDOWN_MS - monthlyElapsed
          : 0,
    });

    // Ekspedisi Pet & Ladang
    const exp = state.petExpedition;
    const expedition = exp
      ? {
          petLabel: getPetDisplayName(exp.pet, state.pets[exp.pet].stage),
          zoneName: PET_EXPEDITION_ZONE_MAP.get(exp.zoneId)?.name ?? exp.zoneId,
          remainingMs: Math.max(0, exp.endsAt - nowMs),
          ready: nowMs >= exp.endsAt,
        }
      : null;

    entriesByKey.set("pet_expedition", {
      key: "pet_expedition",
      label: ".ekspedisipet",
      category: "petualangan",
      durationMs: PET_EXPEDITION_DURATION_MS,
      remainingMs: expedition && !expedition.ready ? expedition.remainingMs : 0,
    });

    const plots = state.farm.plots;
    let farmSummary: CooldownSummary["farmSummary"] = null;
    if (plots.length > 0) {
      const readyCount = plots.filter((plot) => nowMs >= plot.readyAt).length;
      const nextReadyRemainingMs =
        readyCount > 0 ? 0 : Math.min(...plots.map((plot) => Math.max(0, plot.readyAt - nowMs)));
      farmSummary = {
        plantedCount: plots.length,
        readyCount,
        nextReadyRemainingMs,
      };
    }

    entriesByKey.set("panenladang", {
      key: "panenladang",
      label: ".panenladang",
      category: "petualangan",
      durationMs: 0,
      durationLabel: "Sesuai Bibit",
      remainingMs: farmSummary?.readyCount === 0 ? farmSummary.nextReadyRemainingMs : 0,
    });

    // Kencan NPC (primary partner atau tanggal kencan terakhir)
    const primaryNpc = getPrimaryNpcPartner(state);
    const latestNpcDateAt =
      primaryNpc?.lastDateAt ??
      state.npcRomance.partners.reduce((maxAt, partner) => Math.max(maxAt, partner.lastDateAt), 0);
    const npcDateElapsed = latestNpcDateAt > 0 ? Math.max(0, nowMs - latestNpcDateAt) : NPC_DATE_COOLDOWN_MS;
    entriesByKey.set("npc_date", {
      key: "npc_date",
      label: ".kencan",
      category: "arena",
      durationMs: NPC_DATE_COOLDOWN_MS,
      remainingMs:
        latestNpcDateAt > 0 && npcDateElapsed < NPC_DATE_COOLDOWN_MS
          ? NPC_DATE_COOLDOWN_MS - npcDateElapsed
          : 0,
    });

    // Fitur Sosial & AI (in-memory service cooldowns)
    entriesByKey.set("menfess", {
      key: "menfess",
      label: ".menfess",
      category: "arena",
      durationMs: MENFESS_COOLDOWN_MS,
      remainingMs: externalRemainingMs?.menfess ?? menfessService.getRemainingCooldownMs(userJid, nowMs),
    });

    entriesByKey.set("ai", {
      key: "ai",
      label: ".ai",
      category: "arena",
      durationMs: AI_COOLDOWN_MS,
      remainingMs:
        externalRemainingMs?.ai ?? openRouterService.getRemainingCooldownMs(groupJid, userJid, nowMs),
    });

    const orderedKeys = [
      // Kerja & Bisnis
      "mulung",
      "kerja",
      "ojek",
      "nambang",
      "berburu",
      "mancing",
      "bansos",
      "career_shift",
      "startup_dividend",
      "stock_dividend",
      "panen",
      "berbisnis",
      // Klaim Berkala
      "daily",
      "gaji",
      "spin_day",
      "weekly",
      "monthly",
      // Petualangan & RPG
      "adventure",
      "fight_kucing",
      "fight_kyubi",
      "fight_centaur",
      "fight_griffin",
      "fight_naga",
      "fight_phonix",
      "fight_titan",
      "fight_monarch",
      "fight_overlord",
      "nebang",
      "berkebon",
      "dungeon",
      "worldboss_hit",
      "sabungpet",
      "gengbuff",
      "pet_expedition",
      "panenladang",
      // Kriminal & PvP
      "korupsi",
      "megakorupsi",
      "pajak",
      "maling",
      "serang",
      "bounty_hunt",
      // Arena, Sosial & AI
      "casino",
      "balap_kuda",
      "balap_siput",
      "aduayam",
      "tebakwarna",
      "sedekah",
      "npc_cocok",
      "npc_date",
      "menfess",
      "ai",
    ];

    const entries = orderedKeys
      .map((key) => entriesByKey.get(key))
      .filter((entry): entry is CooldownEntry => entry !== undefined);

    return {
      jailedRemainingMs: getRemainingJailMs(state, nowMs),
      ugdRemainingMs: getRemainingUgdMs(state, nowMs),
      expedition,
      farmSummary,
      entries,
    };
  }
}

export const rpgEconomyService = new RpgEconomyService();
