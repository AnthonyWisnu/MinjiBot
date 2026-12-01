import { randomInt } from "node:crypto";

import { AppUserError } from "../../errors/appUserError";
import {
  DOA_HARIAN_LIST,
  DZIKIR_LIST,
  type DoaSpec,
  type DzikirItem,
  type HaditsSpec,
  type HijriDateInfo,
  type KisahNabiSpec,
  NIAT_SHALAT_LIST,
  type NiatShalatSpec,
} from "./islamiCatalogA";
import { HADITS_LIST, KISAH_NABI_LIST } from "./islamiCatalogB";

export {
  DOA_HARIAN_LIST,
  DZIKIR_LIST,
  type DoaSpec,
  type DzikirItem,
  HADITS_LIST,
  type HaditsSpec,
  type HijriDateInfo,
  KISAH_NABI_LIST,
  type KisahNabiSpec,
  NIAT_SHALAT_LIST,
  type NiatShalatSpec,
};

export class IslamiLocalService {
  getDoa(query?: string): { mode: "list" | "single"; item?: DoaSpec; list?: readonly DoaSpec[] } {
    const q = (query ?? "").trim().toLowerCase();
    if (!q) return { mode: "single", item: DOA_HARIAN_LIST[randomInt(0, DOA_HARIAN_LIST.length)] };
    if (q === "list" || q === "daftar") return { mode: "list", list: DOA_HARIAN_LIST };
    const found = DOA_HARIAN_LIST.find((d) => d.id.includes(q) || d.title.toLowerCase().includes(q));
    if (!found) {
      throw new AppUserError(`Doa "${query ?? ""}" tidak ditemukan.\nPilihan: ${DOA_HARIAN_LIST.map((d) => d.id).join(", ")}`);
    }
    return { mode: "single", item: found };
  }

  getNiatShalat(query?: string): { mode: "list" | "single"; item?: NiatShalatSpec; list?: readonly NiatShalatSpec[] } {
    const q = (query ?? "").trim().toLowerCase();
    if (!q || q === "list" || q === "daftar") return { mode: "list", list: NIAT_SHALAT_LIST };
    const found = NIAT_SHALAT_LIST.find((n) => n.id.includes(q) || n.title.toLowerCase().includes(q));
    if (!found) {
      throw new AppUserError(`Niat shalat "${query ?? ""}" tidak ditemukan.\nPilihan: ${NIAT_SHALAT_LIST.map((n) => n.id).join(", ")}`);
    }
    return { mode: "single", item: found };
  }

  getDzikir(): readonly DzikirItem[] {
    return DZIKIR_LIST;
  }

  getHadits(rawNumber?: string): HaditsSpec {
    const trimmed = (rawNumber ?? "").trim();
    if (!trimmed) {
      return (
        HADITS_LIST[randomInt(0, HADITS_LIST.length)] ?? {
          number: 1,
          topic: "Niat",
          narrator: "HR. Bukhari & Muslim",
          text: "Sesungguhnya setiap amalan itu tergantung pada niatnya.",
        }
      );
    }
    const byNum = HADITS_LIST.find((h) => h.number === Number.parseInt(trimmed, 10));
    if (byNum) return byNum;

    const lower = trimmed.toLowerCase();
    const byTopic = HADITS_LIST.find((h) => h.topic.toLowerCase().includes(lower) || h.text.toLowerCase().includes(lower));
    if (byTopic) return byTopic;

    throw new AppUserError(`Hadits "${trimmed}" tidak ditemukan. Gunakan nomor 1-${String(HADITS_LIST.length)} atau tanpa argumen untuk acak.`);
  }

  getKisahNabi(query?: string): { mode: "list" | "single"; item?: KisahNabiSpec; list?: readonly KisahNabiSpec[] } {
    const q = (query ?? "").trim().toLowerCase().replace(/^nabi\s+/, "");
    if (!q || q === "list" || q === "daftar") return { mode: "list", list: KISAH_NABI_LIST };
    const found = KISAH_NABI_LIST.find((k) => k.id === q || k.id.includes(q) || k.name.toLowerCase().includes(q));
    if (!found) {
      throw new AppUserError(`Kisah nabi "${query ?? ""}" tidak ditemukan.\nPilihan: ${KISAH_NABI_LIST.map((k) => k.id).join(", ")}`);
    }
    return { mode: "single", item: found };
  }

  getHijriDate(date: Date = new Date()): HijriDateInfo {
    const gregorianLabel = new Intl.DateTimeFormat("id-ID", {
      timeZone: "Asia/Jakarta", weekday: "long", day: "numeric", month: "long", year: "numeric",
    }).format(date);

    const parts = new Intl.DateTimeFormat("id-ID-u-ca-islamic-umalqura", {
      timeZone: "Asia/Jakarta", day: "numeric", month: "long", year: "numeric",
    }).formatToParts(date);
    const hijriDay = parts.find((p) => p.type === "day")?.value ?? "";
    const hijriMonth = parts.find((p) => p.type === "month")?.value ?? "";
    const hijriYear = parts.find((p) => p.type === "year")?.value ?? "";
    const lowerMonth = hijriMonth.toLowerCase();

    let specialNote: string | null = null;
    if (lowerMonth.includes("ramad")) specialNote = "Bulan Suci Ramadhan";
    else if (lowerMonth.includes("syawal") && hijriDay === "1") specialNote = "Hari Raya Idul Fitri 1 Syawal";
    else if (lowerMonth.includes("zulhij") && hijriDay === "10") specialNote = "Hari Raya Idul Adha 10 Dzulhijjah";
    else if (lowerMonth.includes("muhar") && hijriDay === "1") specialNote = "Tahun Baru Islam 1 Muharram";

    return {
      gregorianLabel,
      hijriLabel: `${hijriDay} ${hijriMonth} ${hijriYear} H`.trim(),
      hijriDay,
      hijriMonth,
      hijriYear,
      specialNote,
    };
  }
}

export const islamiLocalService = new IslamiLocalService();
