import path from "node:path";
import sharp from "sharp";

import { MAX_SAFE_IMAGE_PIXELS } from "../../../utils/imageSafety";
import { type ProfileThemeId } from "../../member/profileThemes";

export type EventBannerScene =
  | "kpk_ott"
  | "penjara_ronda"
  | "masuk_ugd"
  | "jackpot_sultan"
  | "debt_collector"
  | "dana_kaget"
  | "world_boss"
  | "istana_presiden";

export interface SceneTheme {
  fileName: string;
  ribbonText: string;
  ribbonBg: string;
  ribbonFg: string;
  ringColor: string;
  accentColor: string;
  fallbackStart: string;
  fallbackEnd: string;
  tickerText: string;
}

export interface EventBannerInput {
  scene: EventBannerScene;
  headline: string;
  subjectName: string;
  details: string[];
  avatarBuffer?: Buffer | null;
}

export interface SultanBlackCardInput {
  memberName: string;
  customTitle: string | null;
  rank: string;
  level: number;
  prestige: number;
  netWorth: bigint;
  cashBalance: bigint;
  bankBalance: bigint;
  investAndAssetValue: bigint;
  wealthPosition: number;
  avatarBuffer?: Buffer | null;
  themeId?: ProfileThemeId | null;
  featuredPet?: { label: string; level: number } | null;
}

export const BANNER_W = 720;
export const BANNER_H = 450;
export const AVATAR_SIZE = 164;
export const EVENTS_DIR = path.resolve(process.cwd(), "assets", "events");

export const SCENE_THEMES: Record<EventBannerScene, SceneTheme> = {
  kpk_ott: {
    fileName: "kpk_ott.jpg",
    ribbonText: "BREAKING NEWS  |  OPERASI TANGKAP TANGAN KPK",
    ribbonBg: "#DC2626",
    ribbonFg: "#FFFFFF",
    ringColor: "#F97316",
    accentColor: "#FDBA74",
    fallbackStart: "#2A0A0A",
    fallbackEnd: "#0F172A",
    tickerText: "LIVE REPORT MINJIBOT TV  •  TIDAK ADA AMPUN BAGI KORUPTOR GRUP",
  },
  penjara_ronda: {
    fileName: "penjara_ronda.jpg",
    ribbonText: "LAPORAN RONDA MALAM  |  MALING TERTANGKAP BASAH",
    ribbonBg: "#1D4ED8",
    ribbonFg: "#FFFFFF",
    ringColor: "#60A5FA",
    accentColor: "#93C5FD",
    fallbackStart: "#0B162C",
    fallbackEnd: "#1E293B",
    tickerText: "POS RONDA GRUP  •  SIMPAN UANGMU DI .ATM AGAR AMAN DARI MALING",
  },
  masuk_ugd: {
    fileName: "masuk_ugd.jpg",
    ribbonText: "DARURAT MEDIS  |  PASIEN MASUK RUANG UGD",
    ribbonBg: "#BE123C",
    ribbonFg: "#FFFFFF",
    ringColor: "#FB7185",
    accentColor: "#FDA4AF",
    fallbackStart: "#2B0914",
    fallbackEnd: "#0F172A",
    tickerText: "RSUD MINJIBOT  •  GUNAKAN .BEBASUGD ATAU ASURANSI BPJS SULTAN",
  },
  jackpot_sultan: {
    fileName: "jackpot_sultan.jpg",
    ribbonText: "JACKPOT SULTAN  |  KEMENANGAN BESAR GRUP",
    ribbonBg: "#CA8A04",
    ribbonFg: "#0F172A",
    ringColor: "#FDE047",
    accentColor: "#FEF08A",
    fallbackStart: "#2D1C04",
    fallbackEnd: "#0F172A",
    tickerText: "HALL OF SULTAN  •  SALDO MELEDAK! SIAP-SIAP DIPAJAKI WARGA",
  },
  debt_collector: {
    fileName: "debt_collector.jpg",
    ribbonText: "PERINGATAN PINJOL  |  RAZIA DEBT COLLECTOR",
    ribbonBg: "#991B1B",
    ribbonFg: "#FFFFFF",
    ringColor: "#EF4444",
    accentColor: "#FCA5A5",
    fallbackStart: "#240808",
    fallbackEnd: "#18181B",
    tickerText: "KOPERASI MINJI  •  LUNASI TAGIHAN LEWAT .BAYARUTANG SEGERA",
  },
  dana_kaget: {
    fileName: "dana_kaget.jpg",
    ribbonText: "REBUTAN GRUP  |  DANA KAGET SULTAN TERBUKA",
    ribbonBg: "#B45309",
    ribbonFg: "#FFFFFF",
    ringColor: "#FBBF24",
    accentColor: "#FDE68A",
    fallbackStart: "#321606",
    fallbackEnd: "#171717",
    tickerText: "SIAPA CEPAT DIA DAPAT  •  KETIK .AMBILKAGET SEKARANG JUGA",
  },
  world_boss: {
    fileName: "world_boss.jpg",
    ribbonText: "WORLD BOSS RAID  |  ANCAMAN RAKSASA MUNCUL",
    ribbonBg: "#7E22CE",
    ribbonFg: "#FFFFFF",
    ringColor: "#C084FC",
    accentColor: "#E9D5FF",
    fallbackStart: "#1F0A33",
    fallbackEnd: "#0F172A",
    tickerText: "ARENA RAID GRUP  •  KEROYOK BOSS BARENG DENGAN .SERANGBOSS",
  },
  istana_presiden: {
    fileName: "istana_presiden.jpg",
    ribbonText: "BERITA ISTANA  |  POLITIK & PEMERINTAHAN GRUP",
    ribbonBg: "#A16207",
    ribbonFg: "#FFFFFF",
    ringColor: "#FACC15",
    accentColor: "#FEF08A",
    fallbackStart: "#261905",
    fallbackEnd: "#111827",
    tickerText: "ISTANA NEGARA GRUP  •  SUARA WARGA MENENTUKAN TAKDIR KAS GRUP",
  },
};

export async function createCircularAvatar(buffer: Buffer, size: number): Promise<Buffer> {
  const maskSvg = Buffer.from(
    `<svg width="${String(size)}" height="${String(size)}" xmlns="http://www.w3.org/2000/svg"><circle cx="${String(size / 2)}" cy="${String(size / 2)}" r="${String(size / 2)}" fill="#ffffff"/></svg>`,
  );

  return sharp(buffer, { animated: false, limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
    .rotate()
    .resize(size, size, { fit: "cover" })
    .ensureAlpha()
    .composite([{ input: maskSvg, blend: "dest-in" }])
    .png()
    .toBuffer();
}
