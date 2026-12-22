import { createHash } from "node:crypto";

import { AppUserError } from "../../errors/appUserError";
import {
  type CompatibilityResult,
  JAVA_DAYS,
  JAVA_PASARAN,
  LUCKY_COLORS,
  MEMBER_FACTS,
  RAMALAN_ASMARA,
  RAMALAN_KARIER,
  RAMALAN_REZEKI,
  type RamalanResult,
  SHIO_ELEMENTS,
  SHIO_LIST,
  type ShioInfo,
  type WetonInfo,
  ZODIAK_MAP,
  type ZodiakInfo,
} from "./socialDrama.catalog";

export type { ZodiakInfo, ShioInfo, WetonInfo, CompatibilityResult, RamalanResult };

function stableHashInt(seed: string): number {
  const digest = createHash("sha256").update(seed).digest();
  return digest.readUInt32BE(0);
}

function getJakartaDateKey(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function renderProgressBar(pct: number): string {
  const filled = Math.round(pct / 10);
  return `[${"#".repeat(filled)}${"-".repeat(10 - filled)}] ${String(pct)}%`;
}

export class SocialDramaService {
  pickRandomMembers<T>(pool: readonly T[], count: number): T[] {
    if (pool.length === 0) {
      throw new AppUserError("Daftar anggota grup tidak dapat dibaca saat ini.");
    }
    const clamped = Math.max(1, Math.min(count, pool.length));
    const arr = [...pool];
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = arr[i];
      const swap = arr[j];
      if (tmp !== undefined && swap !== undefined) {
        arr[i] = swap;
        arr[j] = tmp;
      }
    }
    return arr.slice(0, clamped);
  }

  computeCompatibility(idA: string, idB: string): CompatibilityResult {
    const pair = [idA.toLowerCase(), idB.toLowerCase()].sort().join("::");
    const pct = (stableHashInt(`ship::${pair}`) % 100) + 1;
    let verdict: string;
    if (pct >= 90) {
      verdict = "Jodoh Sejati! Langsung gas .nikah aja!";
    } else if (pct >= 75) {
      verdict = "Cocok Banget! Chemistry-nya bukan main.";
    } else if (pct >= 55) {
      verdict = "Lumayan Serasi, tinggal sering ngobrol bareng.";
    } else if (pct >= 35) {
      verdict = "Masih Friendzone Tipis-Tipis, perlu usaha ekstra.";
    } else {
      verdict = "Mending jadi bestie atau partner mabar aja dulu wkwk.";
    }
    return { percentage: pct, verdict, bar: renderProgressBar(pct) };
  }

  getMemberFact(targetId: string): string {
    const idx = stableHashInt(`fact::${targetId}::${getJakartaDateKey()}`) % MEMBER_FACTS.length;
    return MEMBER_FACTS[idx] ?? MEMBER_FACTS[0];
  }

  getDailyRamalan(targetId: string, now = new Date()): RamalanResult {
    const dayKey = getJakartaDateKey(now);
    const h = stableHashInt(`ramalan::${targetId}::${dayKey}`);
    return {
      rezeki: RAMALAN_REZEKI[h % RAMALAN_REZEKI.length] ?? RAMALAN_REZEKI[0],
      asmara: RAMALAN_ASMARA[(h >>> 4) % RAMALAN_ASMARA.length] ?? RAMALAN_ASMARA[0],
      karier: RAMALAN_KARIER[(h >>> 8) % RAMALAN_KARIER.length] ?? RAMALAN_KARIER[0],
      angkaHoki: (h % 99) + 1,
      warnaHoki: LUCKY_COLORS[(h >>> 12) % LUCKY_COLORS.length] ?? LUCKY_COLORS[0],
    };
  }

  getZodiak(rawName: string): ZodiakInfo {
    const key = rawName.trim().toLowerCase();
    const info = Object.hasOwn(ZODIAK_MAP, key) ? ZODIAK_MAP[key] : undefined;
    if (!info) {
      throw new AppUserError(
        "Zodiak tidak dikenali. Pilih: aries, taurus, gemini, cancer, leo, virgo, libra, scorpio, sagitarius, capricorn, aquarius, pisces.",
      );
    }
    return info;
  }

  getShio(year: number): ShioInfo {
    if (!Number.isInteger(year) || year < 1900 || year > 2100) {
      throw new AppUserError(
        "Masukkan tahun lahir yang valid antara 1900 sampai 2100. Contoh: *.shio 2002*",
      );
    }
    // 1900 = Tikus (index 0)
    const idx = (((year - 1900) % 12) + 12) % 12;
    const entry = SHIO_LIST[idx] ?? SHIO_LIST[0];
    const element = SHIO_ELEMENTS[year % 10] ?? "Kayu";
    return {
      year,
      shio: entry.shio,
      element,
      traits: entry.traits,
    };
  }

  calculateWeton(rawDate: string): WetonInfo {
    const match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(rawDate.trim());
    if (!match?.[1] || !match[2] || !match[3]) {
      throw new AppUserError(
        "Format tanggal salah. Gunakan DD-MM-YYYY.\nContoh: *.weton 17-08-1945*",
      );
    }

    const day = Number.parseInt(match[1], 10);
    const month = Number.parseInt(match[2], 10);
    const year = Number.parseInt(match[3], 10);
    if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1900 || year > 2100) {
      throw new AppUserError("Tanggal tidak valid. Gunakan format DD-MM-YYYY (tahun 1900-2100).");
    }

    const utcMs = Date.UTC(year, month - 1, day);
    const d = new Date(utcMs);
    if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
      throw new AppUserError("Tanggal kalender tersebut tidak ada.");
    }

    const dayIdx = d.getUTCDay(); // 0=Minggu .. 6=Sabtu
    const daysSinceEpoch = Math.floor(utcMs / 86_400_000);
    const pasaranIdx = (((daysSinceEpoch + 3) % 5) + 5) % 5;

    const dayInfo = JAVA_DAYS[dayIdx] ?? JAVA_DAYS[0];
    const pasaranInfo = JAVA_PASARAN[pasaranIdx] ?? JAVA_PASARAN[0];
    const totalNeptu = dayInfo.neptu + pasaranInfo.neptu;

    let watak: string;
    if (totalNeptu >= 16) {
      watak = "Berwibawa tinggi, rezeki luas, berjiwa pemimpin, dan mudah disegani.";
    } else if (totalNeptu >= 13) {
      watak = "Cerdas, ulet, pandai bergaul, dan membawa keberuntungan bagi lingkungan sekitar.";
    } else if (totalNeptu >= 10) {
      watak = "Tenang, teliti, setia kawan, dan rezekinya mengalir stabil.";
    } else {
      watak = "Sederhana, rendah hati, tekun, dan tajam intuisinya.";
    }

    const dateLabel = `${String(day).padStart(2, "0")}-${String(month).padStart(2, "0")}-${String(year)}`;
    return {
      dateLabel,
      dayName: dayInfo.name,
      pasaran: pasaranInfo.name,
      wetonLabel: `${dayInfo.name} ${pasaranInfo.name}`,
      dayNeptu: dayInfo.neptu,
      pasaranNeptu: pasaranInfo.neptu,
      totalNeptu,
      watak,
    };
  }
}

export const socialDramaService = new SocialDramaService();
