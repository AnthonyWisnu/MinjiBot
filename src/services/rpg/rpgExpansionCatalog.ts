import { toWibDateKey } from "../../utils/wibDate";
import type { MemberRank } from "../member/rank.service";
import { PROPERTY_MIN_HARVEST_MS } from "./cooldownCatalog";
import {
  EXCHANGE_BUY_FEE_BPS,
  EXCHANGE_SELL_TAX_BPS,
  getDynamicMarketSnapshot,
  type DynamicMarketConfig,
} from "./dynamicMarket.engine";

export { PROPERTY_MIN_HARVEST_MS };

export interface DailyQuestSpec {
  id: "absen_harian" | "pekerja_keras" | "warga_aktif" | "bonus_semua";
  title: string;
  description: string;
  rewardMoney: bigint;
  rewardLimit: number;
  rewardXp: number;
}

export const DAILY_QUEST_SPECS: readonly DailyQuestSpec[] = [
  {
    id: "absen_harian",
    title: "Absen Harian",
    description: "Klaim .daily hari ini",
    rewardMoney: 1_200_000n,
    rewardLimit: 3,
    rewardXp: 100,
  },
  {
    id: "pekerja_keras",
    title: "Pekerja Keras",
    description: "Lakukan minimal 2 aksi RPG hari ini (.kerja/.nambang/.adventure/dll)",
    rewardMoney: 2_000_000n,
    rewardLimit: 4,
    rewardXp: 150,
  },
  {
    id: "warga_aktif",
    title: "Warga Tongkrongan",
    description: "Aktif chat di grup hari ini (min. 5 pesan) atau punya investasi/aset",
    rewardMoney: 1_500_000n,
    rewardLimit: 3,
    rewardXp: 120,
  },
  {
    id: "bonus_semua",
    title: "Sapubersih Misi",
    description: "Selesaikan ketiga misi harian di atas",
    rewardMoney: 3_500_000n,
    rewardLimit: 5,
    rewardXp: 300,
  },
] as const;

export interface AchievementSpec {
  id: string;
  badge: string;
  title: string;
  requirement: string;
  rewardMoney: bigint;
  rewardLimit: number;
  rewardXp: number;
}

export const ACHIEVEMENT_SPECS: readonly AchievementSpec[] = [
  {
    id: "jutawan",
    badge: "[JUTAWAN]",
    title: "Jutawan Grup",
    requirement: "Total kekayaan (Dompet+Bank+Deposito) >= Rp 25 Juta",
    rewardMoney: 2_000_000n,
    rewardLimit: 3,
    rewardXp: 200,
  },
  {
    id: "miliarder",
    badge: "[MILIARDER]",
    title: "Miliarder Tongkrongan",
    requirement: "Total kekayaan (Dompet+Bank+Deposito) >= Rp 1 Miliar",
    rewardMoney: 15_000_000n,
    rewardLimit: 8,
    rewardXp: 600,
  },
  {
    id: "triliuner",
    badge: "[TRILIUNER]",
    title: "Crazy Rich Triliuner",
    requirement: "Total kekayaan (Dompet+Bank+Deposito) >= Rp 1 Triliun",
    rewardMoney: 150_000_000n,
    rewardLimit: 25,
    rewardXp: 2_500,
  },
  {
    id: "petualang",
    badge: "[PETUALANG]",
    title: "Petualang Tangguh",
    requirement: "Mencapai Level 5 ke atas (.levelup)",
    rewardMoney: 3_000_000n,
    rewardLimit: 4,
    rewardXp: 300,
  },
  {
    id: "legenda_xp",
    badge: "[EPIC+]",
    title: "Sepuh Berpengalaman",
    requirement: "Mencapai Rank Epic (40.000+ XP)",
    rewardMoney: 8_000_000n,
    rewardLimit: 10,
    rewardXp: 500,
  },
  {
    id: "juragan_properti",
    badge: "[JURAGAN]",
    title: "Juragan Properti",
    requirement: "Memiliki minimal 3 unit properti",
    rewardMoney: 4_000_000n,
    rewardLimit: 5,
    rewardXp: 350,
  },
  {
    id: "investor_bursa",
    badge: "[INVESTOR]",
    title: "Investor Bursa",
    requirement: "Memiliki saham (.belisaham) atau kripto (.crypto)",
    rewardMoney: 2_500_000n,
    rewardLimit: 4,
    rewardXp: 250,
  },
  {
    id: "kolektor_kartu",
    badge: "[KOLEKTOR]",
    title: "Kolektor Kartu",
    requirement: "Mengoleksi minimal 5 kartu gacha unik",
    rewardMoney: 5_000_000n,
    rewardLimit: 6,
    rewardXp: 400,
  },
  {
    id: "raja_kartu_ur",
    badge: "[UR HUNTER]",
    title: "Pemburu Kartu Ultra Rare",
    requirement: "Mendapatkan minimal 1 kartu tier UR (.gachakartu)",
    rewardMoney: 15_000_000n,
    rewardLimit: 15,
    rewardXp: 1_000,
  },
  {
    id: "pasangan_sah",
    badge: "[SAH]",
    title: "Pasangan Resmi Grup",
    requirement: "Menikah secara resmi lewat .nikah",
    rewardMoney: 3_500_000n,
    rewardLimit: 5,
    rewardXp: 300,
  },
  {
    id: "sultan_berkelas",
    badge: "[GELAR]",
    title: "Sultan Bergelar",
    requirement: "Memiliki gelar custom lewat .beligelar",
    rewardMoney: 3_000_000n,
    rewardLimit: 4,
    rewardXp: 250,
  },
  {
    id: "aktif_grup",
    badge: "[RAMAI]",
    title: "Penghidup Suasana",
    requirement: "Mengirim minimal 100 pesan di grup",
    rewardMoney: 2_000_000n,
    rewardLimit: 5,
    rewardXp: 350,
  },
] as const;

export interface PropertySpec {
  id: string;
  name: string;
  minLevel: number;
  price: bigint;
  incomePerHour: bigint;
  maxOwned: number;
}

export const PROPERTY_CATALOG: readonly PropertySpec[] = [
  {
    id: "warung",
    name: "Warung Kopi Tongkrongan",
    minLevel: 1,
    price: 15_000_000n,
    incomePerHour: 45_000n,
    maxOwned: 50,
  },
  {
    id: "kosan",
    name: "Kos-Kosan 10 Pintu",
    minLevel: 10,
    price: 50_000_000n,
    incomePerHour: 145_000n,
    maxOwned: 30,
  },
  {
    id: "cafe",
    name: "Cafe Estetik 24 Jam",
    minLevel: 25,
    price: 150_000_000n,
    incomePerHour: 420_000n,
    maxOwned: 20,
  },
  {
    id: "spbu",
    name: "SPBU Pasti Pas",
    minLevel: 45,
    price: 450_000_000n,
    incomePerHour: 1_220_000n,
    maxOwned: 15,
  },
  {
    id: "hotel",
    name: "Hotel Bintang 5",
    minLevel: 80,
    price: 1_400_000_000n,
    incomePerHour: 3_650_000n,
    maxOwned: 10,
  },
  {
    id: "mall",
    name: "Mall Pusat Kota",
    minLevel: 130,
    price: 4_500_000_000n,
    incomePerHour: 11_400_000n,
    maxOwned: 8,
  },
  {
    id: "maskapai",
    name: "Maskapai Jet Pribadi",
    minLevel: 200,
    price: 15_000_000_000n,
    incomePerHour: 36_500_000n,
    maxOwned: 5,
  },
  {
    id: "pulau",
    name: "Pulau Resort Pribadi",
    minLevel: 300,
    price: 50_000_000_000n,
    incomePerHour: 120_000_000n,
    maxOwned: 3,
  },
  {
    id: "kota",
    name: "Kota Mandiri Pribadi",
    minLevel: 450,
    price: 150_000_000_000n,
    incomePerHour: 350_000_000n,
    maxOwned: 2,
  },
] as const;

export const PROPERTY_MAP = new Map<string, PropertySpec>(
  PROPERTY_CATALOG.map((item) => [item.id, item]),
);

export const PROPERTY_SELL_REFUND_PERCENT = 65;
export const PROPERTY_HARVEST_TAX_PERCENT = 10;
export const PROPERTY_MAX_ACCUMULATION_HOURS = 24;
export const MAX_PROPERTY_TRADE_QTY = 50;

export interface RankSalarySpec {
  money: bigint;
  limit: number;
  xp: number;
}

export const RANK_SALARY_TABLE: Record<MemberRank, RankSalarySpec> = {
  Warrior: { money: 800_000n, limit: 2, xp: 60 },
  Elite: { money: 1_800_000n, limit: 3, xp: 90 },
  Master: { money: 3_200_000n, limit: 4, xp: 120 },
  Grandmaster: { money: 5_000_000n, limit: 5, xp: 160 },
  Epic: { money: 7_500_000n, limit: 6, xp: 200 },
  Legend: { money: 11_000_000n, limit: 8, xp: 260 },
  Mythic: { money: 17_000_000n, limit: 10, xp: 340 },
  "Mythical Honor": { money: 30_000_000n, limit: 12, xp: 450 },
  "Mythical Glory": { money: 50_000_000n, limit: 15, xp: 600 },
  "Immortal [MAX]": { money: 100_000_000n, limit: 20, xp: 850 },
};

export const DEPOSITO_MIN_AMOUNT = 5_000_000n;
export const DEPOSITO_MAX_PRINCIPAL = 100_000_000_000n; // Maks pokok deposito Rp 100 Miliar
export const DEPOSITO_DAILY_INTEREST_PERCENT = 2; // 2% per hari (maks 7 hari = 14%)
export const DEPOSITO_MAX_INTEREST_DAYS = 7;

export interface StockSpec {
  ticker: string;
  name: string;
  sector: string;
  baseLotPrice: bigint;
  volatility: number;
  seedOffset: number;
}

export const STOCK_CATALOG: readonly StockSpec[] = [
  {
    ticker: "BBCA",
    name: "Bank Central Tongkrongan",
    sector: "Perbankan",
    baseLotPrice: 1_000_000n,
    volatility: 0.14,
    seedOffset: 701,
  },
  {
    ticker: "BBRI",
    name: "Bank Rakyat Sultan",
    sector: "Perbankan",
    baseLotPrice: 580_000n,
    volatility: 0.17,
    seedOffset: 733,
  },
  {
    ticker: "TLKM",
    name: "Telkom Sinyal Hilang",
    sector: "Telekomunikasi",
    baseLotPrice: 420_000n,
    volatility: 0.19,
    seedOffset: 769,
  },
  {
    ticker: "ICBP",
    name: "Indomie Mie Instan",
    sector: "Konsumer",
    baseLotPrice: 1_150_000n,
    volatility: 0.12,
    seedOffset: 809,
  },
  {
    ticker: "ANTM",
    name: "Aneka Tambang Emas",
    sector: "Komoditas",
    baseLotPrice: 280_000n,
    volatility: 0.28,
    seedOffset: 853,
  },
  {
    ticker: "GOTO",
    name: "GoTo Ojol Semesta",
    sector: "Teknologi",
    baseLotPrice: 120_000n,
    volatility: 0.42,
    seedOffset: 887,
  },
  {
    ticker: "NGPI",
    name: "Kopi Kenangan Mantan",
    sector: "Kuliner",
    baseLotPrice: 350_000n,
    volatility: 0.3,
    seedOffset: 929,
  },
  {
    ticker: "MNJI",
    name: "MinjiBot Tech Tbk",
    sector: "AI & Bot",
    baseLotPrice: 2_500_000n,
    volatility: 0.35,
    seedOffset: 977,
  },
] as const;

export const STOCK_MAP = new Map<string, StockSpec>(
  STOCK_CATALOG.map((item) => [item.ticker, item]),
);

const STOCK_MIN_REFRESH_MS = 25 * 60 * 1000;
const STOCK_MAX_REFRESH_MS = 40 * 60 * 1000;
export const STOCK_MARKET_OPEN_HOUR_WIB = 6;
export const STOCK_MARKET_CLOSE_HOUR_WIB = 23;
export const STOCK_MARKET_HOURS_LABEL = "06:00 – 23:00 WIB";
export const MAX_STOCK_BUY_LOTS_PER_TX = 1_000;
export const MAX_STOCK_LOTS_PER_TICKER = 50_000;
export const MAX_STOCK_PORTFOLIO_VALUE = 250_000_000_000n; // Maks total nilai portofolio saham Rp 250 Miliar
export const STOCK_DIVIDEND_MIN_HOLD_MS = 24 * 60 * 60 * 1000;
export const STOCK_DIVIDEND_RATE_BPS = 35; // 0,35% per hari dari nilai pasar saham >= 24 jam

export interface StockMarketSessionStatus {
  isOpen: boolean;
  openTimeLabel: string;
  nextTransitionMs: number;
}

/**
 * Mengecek jam operasional Bursa Saham lokal (buka 06:00 – 23:00 WIB setiap hari).
 * Di luar jam tersebut (23:00 – 06:00 WIB), perdagangan saham libur dan harga bertahan di harga penutupan terakhir.
 */
export function resolveStockMarketSession(now: Date = new Date()): StockMarketSessionStatus {
  const nowMs = now.getTime();
  const wibKey = toWibDateKey(now);
  const openHourStr = String(STOCK_MARKET_OPEN_HOUR_WIB).padStart(2, "0");
  const closeHourStr = String(STOCK_MARKET_CLOSE_HOUR_WIB).padStart(2, "0");
  const todayOpenMs = new Date(`${wibKey}T${openHourStr}:00:00+07:00`).getTime();
  const todayCloseMs = new Date(`${wibKey}T${closeHourStr}:00:00+07:00`).getTime();

  if (nowMs >= todayOpenMs && nowMs < todayCloseMs) {
    return {
      isOpen: true,
      openTimeLabel: STOCK_MARKET_HOURS_LABEL,
      nextTransitionMs: Math.max(1_000, todayCloseMs - nowMs),
    };
  }

  const nextOpenMs = nowMs < todayOpenMs ? todayOpenMs : todayOpenMs + 24 * 60 * 60 * 1_000;
  return {
    isOpen: false,
    openTimeLabel: STOCK_MARKET_HOURS_LABEL,
    nextTransitionMs: Math.max(1_000, nextOpenMs - nowMs),
  };
}

const STOCK_MARKET_CONFIG: DynamicMarketConfig = {
  marketId: "stocks",
  minRefreshMs: STOCK_MIN_REFRESH_MS,
  maxRefreshMs: STOCK_MAX_REFRESH_MS,
  shockChance: 0.12,
  meanPullFactor: 0.04,
  assets: STOCK_CATALOG.map((s) => ({
    id: s.ticker,
    volatility: s.volatility,
    minMultiplier: 0.65,
    maxMultiplier: 1.65,
    targetMeanMultiplier: 1,
  })),
};

function computeStockPriceFromMultiplier(spec: StockSpec, multiplier: number): bigint {
  const safeMult = Math.max(0.65, multiplier);
  const basisPoints = BigInt(Math.round(safeMult * 10_000));
  const rawPrice = (spec.baseLotPrice * basisPoints) / 10_000n;
  const rounded = ((rawPrice + 2_500n) / 5_000n) * 5_000n;
  return rounded < 25_000n ? 25_000n : rounded;
}

export interface StockQuote {
  ticker: string;
  name: string;
  sector: string;
  lotPrice: bigint;
  previousLotPrice: bigint;
  changePercent: number;
  shocked?: "pump" | "crash" | null;
}

export interface StockMarketOverview {
  quotes: StockQuote[];
  session: StockMarketSessionStatus;
  nextRefreshMs: number;
  buyFeePercent: number;
  sellTaxPercent: number;
}

export function getStockMarketOverviewAt(now: Date = new Date()): StockMarketOverview {
  const session = resolveStockMarketSession(now);
  const snapshot = getDynamicMarketSnapshot(STOCK_MARKET_CONFIG, now.getTime(), session.isOpen);
  const quotes: StockQuote[] = STOCK_CATALOG.map((spec) => {
    const asset = snapshot.assets[spec.ticker];
    const lotPrice = computeStockPriceFromMultiplier(spec, asset?.multiplier ?? 1);
    const previousLotPrice = computeStockPriceFromMultiplier(
      spec,
      asset?.previousMultiplier ?? 1,
    );
    const changePercent =
      previousLotPrice > 0n
        ? Number(((lotPrice - previousLotPrice) * 1000n) / previousLotPrice) / 10
        : 0;
    return {
      ticker: spec.ticker,
      name: spec.name,
      sector: spec.sector,
      lotPrice,
      previousLotPrice,
      changePercent,
      shocked: asset?.shocked ?? null,
    };
  });
  return {
    quotes,
    session,
    nextRefreshMs: snapshot.nextRefreshMs,
    buyFeePercent: EXCHANGE_BUY_FEE_BPS / 100,
    sellTaxPercent: EXCHANGE_SELL_TAX_BPS / 100,
  };
}

export function getStockQuotesAt(now: Date = new Date()): StockQuote[] {
  return getStockMarketOverviewAt(now).quotes;
}

export type GachaRarity = "R" | "SR" | "SSR" | "UR";

export interface GachaCardSpec {
  id: string;
  serial: string;
  name: string;
  subtitle: string;
  rarity: GachaRarity;
  power: number;
  quote: string;
  duplicateCashback: bigint;
}

export const GACHA_PULL_PRICE = 10_000_000n;

export const GACHA_CARDS: readonly GachaCardSpec[] = [
  // R (55% rate) - 8 cards
  {
    id: "r_sider_handal",
    serial: "001",
    name: "Sider Berbakat",
    subtitle: "Penjaga Read-Only",
    rarity: "R",
    power: 120,
    quote: "Online terus tapi cuma baca doang.",
    duplicateCashback: 1_500_000n,
  },
  {
    id: "r_tukang_kopi",
    serial: "002",
    name: "Barista Angkringan",
    subtitle: "Kopi Sachet Expert",
    rarity: "R",
    power: 135,
    quote: "Begadang demi push rank sampe subuh.",
    duplicateCashback: 1_500_000n,
  },
  {
    id: "r_ojol_ngebut",
    serial: "003",
    name: "Driver Ojol Turbo",
    subtitle: "Raja Jalan Pintas",
    rarity: "R",
    power: 150,
    quote: "Sesuai titik ya kak, jangan geser.",
    duplicateCashback: 1_500_000n,
  },
  {
    id: "r_pemburu_wifi",
    serial: "004",
    name: "Pemburu WiFi Gratis",
    subtitle: "Pencari Sinyal 5 Bar",
    rarity: "R",
    power: 145,
    quote: "Mas, password WiFi-nya apa ya?",
    duplicateCashback: 1_500_000n,
  },
  {
    id: "r_anak_indomie",
    serial: "005",
    name: "Chef Mie Instan",
    subtitle: "Telur Setengah Matang",
    rarity: "R",
    power: 160,
    quote: "Satu kurang, dua kebanyakan.",
    duplicateCashback: 1_500_000n,
  },
  {
    id: "r_kolektor_stiker",
    serial: "006",
    name: "Kolektor Stiker Aib",
    subtitle: "Arsiparis Tongkrongan",
    rarity: "R",
    power: 170,
    quote: "Semua muka kaget sudah aman di galeri.",
    duplicateCashback: 1_500_000n,
  },
  {
    id: "r_tukang_tidur",
    serial: "007",
    name: "Juara Tidur Siang",
    subtitle: "Alarm Hanyalah Hiasan",
    rarity: "R",
    power: 155,
    quote: "Lima menit lagi, beneran deh.",
    duplicateCashback: 1_500_000n,
  },
  {
    id: "r_kucing_oren",
    serial: "008",
    name: "Kucing Oren Barbar",
    subtitle: "Penguasa Gang Sebelah",
    rarity: "R",
    power: 180,
    quote: "Tidak ada rasa takut, hanya gaspol.",
    duplicateCashback: 1_500_000n,
  },
  // SR (30% rate) - 6 cards
  {
    id: "sr_admin_galak",
    serial: "009",
    name: "Admin Grup Tegas",
    subtitle: "Pemegang Tombol Kick",
    rarity: "SR",
    power: 320,
    quote: "Share link sembarangan langsung auto terbang.",
    duplicateCashback: 4_000_000n,
  },
  {
    id: "sr_trader_santai",
    serial: "010",
    name: "Trader Lilin Hijau",
    subtitle: "Beli Pucuk Jual Bawah",
    rarity: "SR",
    power: 350,
    quote: "Tenang, ini cuma koreksi sehat.",
    duplicateCashback: 4_000_000n,
  },
  {
    id: "sr_bandar_slot",
    serial: "011",
    name: "Bandar Dadu Legendaris",
    subtitle: "Master Probabilitas",
    rarity: "SR",
    power: 380,
    quote: "All-in sekarang, nangis belakangan.",
    duplicateCashback: 4_000_000n,
  },
  {
    id: "sr_sepuh_coding",
    serial: "012",
    name: "Sepuh Bug Hunter",
    subtitle: "Deploy Jumat Sore",
    rarity: "SR",
    power: 410,
    quote: "Di laptop saya jalan kok.",
    duplicateCashback: 4_000_000n,
  },
  {
    id: "sr_wibu_elit",
    serial: "013",
    name: "Wibu Terhormat",
    subtitle: "Penjaga Lore Anime",
    rarity: "SR",
    power: 390,
    quote: "Manga-nya jauh lebih bagus bro.",
    duplicateCashback: 4_000_000n,
  },
  {
    id: "sr_juragan_kos",
    serial: "014",
    name: "Ibu Kos Berwibawa",
    subtitle: "Penagih Tanggal Satu",
    rarity: "SR",
    power: 430,
    quote: "Halo dek, kosan bulan ini belum ya.",
    duplicateCashback: 4_000_000n,
  },
  // SSR (12% rate) - 4 cards
  {
    id: "ssr_sultan_minji",
    serial: "015",
    name: "Sultan Pemilik Pulau",
    subtitle: "Saldo Tak Terbatas",
    rarity: "SSR",
    power: 680,
    quote: "Uang bukan masalah, yang penting rame.",
    duplicateCashback: 12_000_000n,
  },
  {
    id: "ssr_naga_emas",
    serial: "016",
    name: "Naga Kawah Emas",
    subtitle: "Penjaga Harta RPG",
    rarity: "SSR",
    power: 720,
    quote: "Hanya petualang terkuat yang selamat.",
    duplicateCashback: 12_000_000n,
  },
  {
    id: "ssr_raja_bursa",
    serial: "017",
    name: "Paus Bursa Saham",
    subtitle: "Penggerak Pasar IDX",
    rarity: "SSR",
    power: 750,
    quote: "Sekali borong langsung auto ARA.",
    duplicateCashback: 12_000_000n,
  },
  {
    id: "ssr_detektif_uc",
    serial: "018",
    name: "Master Undercover",
    subtitle: "Raja Bluffing Grup",
    rarity: "SSR",
    power: 710,
    quote: "Percaya aku, bukan aku impostor-nya.",
    duplicateCashback: 12_000_000n,
  },
  // UR (3% rate) - 2 cards
  {
    id: "ur_minji_divine",
    serial: "019",
    name: "Minji Sovereign AI",
    subtitle: "Entitas Tertinggi Bot",
    rarity: "UR",
    power: 999,
    quote: "Seluruh server dan takdir ada di genggamanku.",
    duplicateCashback: 28_000_000n,
  },
  {
    id: "ur_emperor_sultan",
    serial: "020",
    name: "Kaisar Triliuner",
    subtitle: "Penguasa Absolut Ekonomi",
    rarity: "UR",
    power: 980,
    quote: "Membeli grup beserta isinya tanpa berkedip.",
    duplicateCashback: 28_000_000n,
  },
] as const;

export const GACHA_CARD_MAP = new Map<string, GachaCardSpec>(
  GACHA_CARDS.map((card) => [card.id, card]),
);

export function rollGachaCard(randomValue: number = Math.random()): GachaCardSpec {
  const r = Math.max(0, Math.min(0.999999, randomValue));
  let rarity: GachaRarity;
  if (r < 0.03) {
    rarity = "UR";
  } else if (r < 0.15) {
    rarity = "SSR";
  } else if (r < 0.45) {
    rarity = "SR";
  } else {
    rarity = "R";
  }

  const pool = GACHA_CARDS.filter((c) => c.rarity === rarity);
  const index = Math.floor(Math.random() * pool.length);
  const fallback: GachaCardSpec = {
    id: "r_sider_handal",
    serial: "001",
    name: "Sider Berbakat",
    subtitle: "Penjaga Read-Only",
    rarity: "R",
    power: 120,
    quote: "Online terus tapi cuma baca doang.",
    duplicateCashback: 1_500_000n,
  };
  return pool[index] ?? GACHA_CARDS[0] ?? fallback;
}
