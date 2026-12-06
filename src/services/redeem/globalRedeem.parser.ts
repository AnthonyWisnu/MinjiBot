import { randomInt } from "node:crypto";

import { AppUserError } from "../../errors/appUserError";
import { parsePositiveBigIntMoneyInput } from "../../utils/currency";
import { SHOP_ITEM_MAP } from "../rpg/catalogs/coreShop.catalog";
import type { CrateType } from "../rpg/rpgState";
import {
  cloneRewards,
  createEmptyRewards,
  GLOBAL_REDEEM_DEFAULT_DURATION_MS,
  GLOBAL_REDEEM_DEFAULT_MAX_CLAIMS,
  GLOBAL_REDEEM_DEFAULT_MIN_LEVEL,
  GLOBAL_REDEEM_MAX_DURATION_MS,
  GLOBAL_REDEEM_PRESETS,
  hasAnyReward,
  normalizePresetAlias,
  VALID_CRATE_TYPES,
} from "./globalRedeem.catalog";
import type { CreateGlobalRedeemInput, GlobalRedeemRewards, GlobalRedeemScope } from "./globalRedeem.types";

export const REDEEM_CODE_REGEX = /^[A-Z0-9_-]{3,24}$/;
export const RESERVED_REDEEM_SUBCOMMANDS = new Set([
  "BUAT", "CREATE", "FORM", "TEMPLATE", "WIZARD", "KATALOG", "EDIT", "UBAH",
  "LIST", "DAFTAR", "STOP", "HAPUS", "NONAKTIF", "TUTUP", "BC", "BROADCAST",
  "SEBAR", "INFO", "CEK", "HELP", "PANDUAN", "BANTUAN",
]);

const AUTO_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateAutoRedeemCode(prefix = "MINJI"): string {
  let suffix = "";
  for (let i = 0; i < 4; i++) {
    suffix += AUTO_CODE_ALPHABET[randomInt(0, AUTO_CODE_ALPHABET.length)] ?? "X";
  }
  return `${prefix}-${suffix}`;
}

export function parsePositiveIntStrict(raw: string, fieldLabel: string, allowZero = false): number {
  if (!/^\d+$/.test(raw)) {
    throw new AppUserError(`Nilai ${fieldLabel} tidak valid: "${raw}".`);
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(parsed) || (allowZero ? parsed < 0 : parsed <= 0)) {
    throw new AppUserError(
      `Nilai ${fieldLabel} harus berupa bilangan bulat ${allowZero ? ">= 0" : "> 0"}.`,
    );
  }
  return parsed;
}

export function parseGlobalRedeemDurationMs(raw: string): number | null {
  const cleaned = raw.trim().toLowerCase();
  if (cleaned === "permanen" || cleaned === "unlimited" || cleaned === "none" || cleaned === "0") {
    return null;
  }
  const match = /^(\d+)(m|menit|min|j|jam|h|hr|d|hari|day)?$/.exec(cleaned);
  if (!match) {
    throw new AppUserError(`Format durasi "${raw}" salah. Contoh: 6j, 24j, 3hari, atau permanen.`);
  }
  const amount = Number.parseInt(match[1] ?? "0", 10);
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new AppUserError("Durasi kode harus lebih dari 0.");
  }
  const unit = match[2] ?? "j";
  let ms = amount * 60 * 60 * 1000;
  if (unit === "m" || unit === "menit" || unit === "min") {
    ms = amount * 60 * 1000;
  } else if (unit === "d" || unit === "hari" || unit === "day") {
    ms = amount * 24 * 60 * 60 * 1000;
  }
  if (ms > GLOBAL_REDEEM_MAX_DURATION_MS) {
    throw new AppUserError("Durasi maksimal kode event adalah 90 hari.");
  }
  return ms;
}

/** Mem-parsing token qty fleksibel: `name=3`, `name 3`, `3 name`, atau `name`. */
export function parseNameAndQty(token: string, label: string): { id: string; qty: number } {
  const eqParts = token.split("=");
  if (eqParts.length === 2) {
    const id = (eqParts[0] ?? "").trim().toLowerCase();
    const qty = parsePositiveIntStrict((eqParts[1] ?? "").trim(), `${label} ${id}`);
    return { id, qty };
  }
  const spaceParts = token.trim().split(/\s+/).filter(Boolean);
  if (spaceParts.length === 1) {
    return { id: (spaceParts[0] ?? "").toLowerCase(), qty: 1 };
  }
  if (spaceParts.length === 2) {
    const first = spaceParts[0] ?? "";
    const second = spaceParts[1] ?? "";
    if (/^\d+$/.test(second)) {
      return { id: first.toLowerCase(), qty: parsePositiveIntStrict(second, `${label} ${first}`) };
    }
    if (/^\d+$/.test(first)) {
      return { id: second.toLowerCase(), qty: parsePositiveIntStrict(first, `${label} ${second}`) };
    }
  }
  throw new AppUserError(
    `Format ${label} "${token}" tidak valid. Contoh: uncommon 3 atau mythic=1.`,
  );
}

export function isBlankTemplateValue(raw: string): boolean {
  const clean = raw.trim().toLowerCase();
  return clean === "" || clean === "-" || clean === "kosong" || clean === "none" || clean === "tidak" || clean === "skip";
}

export function parseCrateEntries(raw: string, crates: Partial<Record<CrateType, number>>): void {
  if (isBlankTemplateValue(raw)) return;
  const tokens = raw.split(",").map((s) => s.trim()).filter(Boolean);
  if (tokens.length === 0) {
    throw new AppUserError("Format peti salah. Contoh: peti:mythic=1 atau peti: uncommon 2, common 1");
  }
  for (const token of tokens) {
    const { id, qty } = parseNameAndQty(token, "peti");
    const crate = id as CrateType;
    if (!VALID_CRATE_TYPES.includes(crate)) {
      throw new AppUserError(
        `Jenis peti "${crate}" tidak dikenal. Pilihan: ${VALID_CRATE_TYPES.join(", ")}.`,
      );
    }
    crates[crate] = qty;
  }
}

export function parseItemEntries(raw: string, items: Record<string, number>): void {
  if (isBlankTemplateValue(raw)) return;
  const tokens = raw.split(",").map((s) => s.trim()).filter(Boolean);
  if (tokens.length === 0) {
    throw new AppUserError("Format item salah. Contoh: item:elixir=1,jampasir=1 atau item: batutempa 7");
  }
  for (const token of tokens) {
    const { id, qty } = parseNameAndQty(token, "item");
    if (!SHOP_ITEM_MAP.has(id)) {
      throw new AppUserError(
        `ID item "${id}" tidak ada di katalog. Contoh valid: elixir, jampasir, batutempa, kapsulpet, makananpet, berlian.`,
      );
    }
    items[id] = qty;
  }
}

/** Mengurai daftar peti + item campuran dalam satu baris santai (untuk wizard). */
export function parseMixedLootLine(raw: string): {
  crates: Partial<Record<CrateType, number>>;
  items: Record<string, number>;
} {
  const crates: Partial<Record<CrateType, number>> = {};
  const items: Record<string, number> = {};
  if (isBlankTemplateValue(raw)) return { crates, items };

  const tokens = raw.split(",").map((s) => s.trim()).filter(Boolean);
  for (const rawToken of tokens) {
    const token = rawToken.replace(/^(?:peti|crate|item)\s*[:=]?\s*/i, "");
    const { id, qty } = parseNameAndQty(token, "hadiah");
    if (VALID_CRATE_TYPES.includes(id as CrateType)) {
      const c = id as CrateType;
      crates[c] = (crates[c] ?? 0) + qty;
    } else if (SHOP_ITEM_MAP.has(id)) {
      items[id] = (items[id] ?? 0) + qty;
    } else {
      throw new AppUserError(
        `"${id}" tidak ditemukan di daftar Peti maupun Item. Contoh valid: uncommon 3, mythic 3, batutempa 7`,
      );
    }
  }
  return { crates, items };
}

export function splitKeyValueToken(token: string): { key: string; value: string } | null {
  const sepIndex = token.search(/[:=]/);
  if (sepIndex <= 0) return null;
  const key = token.slice(0, sepIndex).trim().toLowerCase();
  const value = token.slice(sepIndex + 1).trim();
  if (!key || !value) return null;
  return { key, value };
}

export interface MutableRedeemDraftState {
  code: string;
  baseRewards: GlobalRedeemRewards;
  overrideLimit?: number;
  overrideMoney?: bigint;
  overridePoints?: number;
  overrideXp?: number;
  overrideCrates: Partial<Record<CrateType, number>>;
  overrideItems: Record<string, number>;
  isMystery?: boolean;
  scope?: GlobalRedeemScope;
  targetTenantCode?: string | null;
  minLevel?: number;
  maxClaims?: number;
  durationMs?: number | null;
  autoBroadcast?: boolean;
  useHidetag?: boolean;
  skipPreview?: boolean;
}

export function createInitialDraftState(code = ""): MutableRedeemDraftState {
  return {
    code,
    baseRewards: createEmptyRewards(),
    overrideCrates: {},
    overrideItems: {},
  };
}

/** Menerapkan satu pasangan key/value opsi kode redeem ke draft bersama. */
export function applyRedeemOption(
  draft: MutableRedeemDraftState,
  rawKey: string,
  rawValue: string,
): void {
  const key = rawKey.trim().toLowerCase();
  const value = rawValue.trim();
  const valLower = value.toLowerCase();

  switch (key) {
    case "kode":
    case "code": {
      if (valLower === "auto") {
        draft.code = generateAutoRedeemCode();
      } else {
        const up = value.toUpperCase();
        if (!REDEEM_CODE_REGEX.test(up) || RESERVED_REDEEM_SUBCOMMANDS.has(up)) {
          throw new AppUserError("Kode harus 3-24 karakter huruf/angka (_ atau -).");
        }
        draft.code = up;
      }
      break;
    }
    case "preset":
    case "paket": {
      if (isBlankTemplateValue(value)) break;
      const presetId = normalizePresetAlias(value);
      if (!presetId) {
        throw new AppUserError(
          `Preset "${value}" tidak dikenal. Pilihan: sapa, weekend, kompensasi, sultan, mystery.`,
        );
      }
      const preset = GLOBAL_REDEEM_PRESETS[presetId];
      draft.baseRewards = cloneRewards(preset.rewards);
      if (preset.isMystery) draft.isMystery = true;
      break;
    }
    case "mode":
      if (valLower === "mystery" || valLower === "acak") draft.isMystery = true;
      else if (valLower === "pasti" || valLower === "tetap") draft.isMystery = false;
      else throw new AppUserError(`Mode "${value}" tidak dikenal. Pilih: pasti atau mystery.`);
      break;
    case "limit":
      draft.overrideLimit = isBlankTemplateValue(value) ? 0 : parsePositiveIntStrict(value, "limit", true);
      break;
    case "uang":
    case "money":
    case "duit": {
      if (valLower === "0" || isBlankTemplateValue(value)) {
        draft.overrideMoney = 0n;
      } else {
        const parsedMoney = parsePositiveBigIntMoneyInput(value);
        if (parsedMoney === null) {
          throw new AppUserError(`Nominal uang "${value}" tidak valid. Contoh: 500rb, 2jt, 1.5jt.`);
        }
        draft.overrideMoney = parsedMoney;
      }
      break;
    }
    case "poin":
    case "point":
      draft.overridePoints = isBlankTemplateValue(value) ? 0 : parsePositiveIntStrict(value, "poin", true);
      break;
    case "xp":
    case "exp":
      draft.overrideXp = isBlankTemplateValue(value) ? 0 : parsePositiveIntStrict(value, "xp", true);
      break;
    case "peti":
    case "crate":
      parseCrateEntries(value, draft.overrideCrates);
      break;
    case "item":
    case "items":
      parseItemEntries(value, draft.overrideItems);
      break;
    case "target":
    case "scope":
    case "grup":
      if (valLower === "all" || valLower === "global" || valLower === "semua") {
        draft.scope = "ALL";
        draft.targetTenantCode = null;
      } else if (valLower === "nonglobal") {
        draft.scope = "NON_GLOBAL";
        draft.targetTenantCode = null;
      } else {
        draft.scope = "GROUP";
        draft.targetTenantCode = value.toUpperCase();
      }
      break;
    case "kuota":
    case "quota":
    case "klaim":
      draft.maxClaims = parsePositiveIntStrict(value, "kuota");
      break;
    case "durasi":
    case "ttl":
    case "expired":
      draft.durationMs = parseGlobalRedeemDurationMs(value);
      break;
    case "minlv":
    case "minlevel":
    case "lv":
      draft.minLevel = isBlankTemplateValue(value) ? 0 : parsePositiveIntStrict(value, "minlv", true);
      break;
    case "bc":
    case "broadcast":
      if (["on", "ya", "true"].includes(valLower)) draft.autoBroadcast = true;
      else if (["off", "tidak", "false"].includes(valLower)) draft.autoBroadcast = false;
      else throw new AppUserError(`Nilai bc "${value}" harus on atau off.`);
      break;
    case "hidetag":
      if (["on", "ya", "true"].includes(valLower)) draft.useHidetag = true;
      else if (["off", "tidak", "false"].includes(valLower)) draft.useHidetag = false;
      else throw new AppUserError(`Nilai hidetag "${value}" harus on atau off.`);
      break;
    case "langsung":
      draft.skipPreview = ["ya", "on", "true", "gas"].includes(valLower);
      break;
    default:
      throw new AppUserError(`Opsi "${key}" tidak dikenal.`);
  }
}

export function finalizeCreateInputFromDraft(
  draft: MutableRedeemDraftState,
  createdBy: string,
): CreateGlobalRedeemInput {
  if (!draft.code || !REDEEM_CODE_REGEX.test(draft.code) || RESERVED_REDEEM_SUBCOMMANDS.has(draft.code)) {
    throw new AppUserError(
      "Kode event harus 3-24 karakter huruf/angka (_ atau -). Contoh: MINJINEVERDIE atau auto",
    );
  }
  const isMystery = draft.isMystery ?? false;
  const rewards: GlobalRedeemRewards = {
    limit: draft.overrideLimit ?? draft.baseRewards.limit,
    money: draft.overrideMoney ?? draft.baseRewards.money,
    points: draft.overridePoints ?? draft.baseRewards.points,
    xp: draft.overrideXp ?? draft.baseRewards.xp,
    crates: { ...draft.baseRewards.crates, ...draft.overrideCrates },
    items: { ...draft.baseRewards.items, ...draft.overrideItems },
  };
  if (!isMystery && !hasAnyReward(rewards)) {
    throw new AppUserError(
      "Tentukan minimal satu hadiah atau preset. Contoh: .koderedeem buat WEEKEND26 preset:weekend",
    );
  }
  return {
    code: draft.code,
    createdBy,
    scope: draft.scope ?? "ALL",
    targetTenantCode: draft.targetTenantCode ?? null,
    rewards,
    isMystery,
    minLevel: draft.minLevel ?? GLOBAL_REDEEM_DEFAULT_MIN_LEVEL,
    maxClaims: draft.maxClaims ?? GLOBAL_REDEEM_DEFAULT_MAX_CLAIMS,
    durationMs: draft.durationMs !== undefined ? draft.durationMs : GLOBAL_REDEEM_DEFAULT_DURATION_MS,
    autoBroadcast: draft.autoBroadcast ?? true,
    useHidetag: draft.useHidetag ?? false,
  };
}

/** Mem-parsing argumen pembuatan kode event 1-baris milik Super Owner. */
export function parseCreateGlobalRedeemArgs(
  args: readonly string[],
  createdBy: string,
): CreateGlobalRedeemInput {
  const first = (args[0] ?? "").trim();
  const initialCode = first.toLowerCase() === "auto" ? generateAutoRedeemCode() : first.toUpperCase();
  if (!initialCode || !REDEEM_CODE_REGEX.test(initialCode) || RESERVED_REDEEM_SUBCOMMANDS.has(initialCode)) {
    throw new AppUserError(
      "Kode event harus 3-24 karakter huruf/angka (_ atau -). Contoh: .koderedeem buat WEEKEND26 preset:weekend",
    );
  }

  const draft = createInitialDraftState(initialCode);
  for (const rawToken of args.slice(1)) {
    const trimmed = rawToken.trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    if (lower === "mystery" || lower === "acak") { draft.isMystery = true; continue; }
    if (lower === "nobc" || lower === "nobroadcast" || lower === "silent") { draft.autoBroadcast = false; continue; }
    if (lower === "bc" || lower === "broadcast") { draft.autoBroadcast = true; continue; }
    if (lower === "nohidetag") { draft.useHidetag = false; continue; }
    if (lower === "hidetag") { draft.useHidetag = true; continue; }
    if (lower === "preview" || lower === "cek") { draft.skipPreview = false; continue; }

    const kv = splitKeyValueToken(trimmed);
    if (!kv) {
      throw new AppUserError(
        `Argumen "${trimmed}" tidak dikenal. Gunakan format kunci:nilai atau pakai .koderedeem form / .koderedeem wizard.`,
      );
    }
    applyRedeemOption(draft, kv.key, kv.value);
  }

  return finalizeCreateInputFromDraft(draft, createdBy);
}
