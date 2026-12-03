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

const CODE_REGEX = /^[A-Z0-9_-]{3,24}$/;
const RESERVED_SUBCOMMANDS = new Set(["BUAT", "CREATE", "LIST", "DAFTAR", "STOP", "HAPUS", "NONAKTIF", "TUTUP", "BC", "BROADCAST", "SEBAR", "INFO", "CEK", "HELP", "PANDUAN"]);

function parsePositiveIntStrict(raw: string, fieldLabel: string, allowZero = false): number {
  if (!/^\d+$/.test(raw)) {
    throw new AppUserError(`Nilai ${fieldLabel} tidak valid: "${raw}".`);
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(parsed) || (allowZero ? parsed < 0 : parsed <= 0)) {
    throw new AppUserError(`Nilai ${fieldLabel} harus berupa bilangan bulat ${allowZero ? ">= 0" : "> 0"}.`);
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

function parseCrateEntries(raw: string, rewards: GlobalRedeemRewards): void {
  const tokens = raw.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (tokens.length === 0) {
    throw new AppUserError("Format peti salah. Contoh: peti:mythic=1 atau peti:common=2,uncommon=1");
  }
  for (const token of tokens) {
    const [crateName, rawQty] = token.split("=");
    const crate = (crateName ?? "").trim() as CrateType;
    if (!VALID_CRATE_TYPES.includes(crate)) {
      throw new AppUserError(
        `Jenis peti "${crate}" tidak dikenal. Pilihan: ${VALID_CRATE_TYPES.join(", ")}.`,
      );
    }
    const qty = rawQty ? parsePositiveIntStrict(rawQty.trim(), `peti ${crate}`) : 1;
    rewards.crates[crate] = qty;
  }
}

function parseItemEntries(raw: string, rewards: GlobalRedeemRewards): void {
  const tokens = raw.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (tokens.length === 0) {
    throw new AppUserError("Format item salah. Contoh: item:elixir=1,jampasir=1");
  }
  for (const token of tokens) {
    const [rawId, rawQty] = token.split("=");
    const itemId = (rawId ?? "").trim();
    if (!SHOP_ITEM_MAP.has(itemId)) {
      throw new AppUserError(
        `ID item "${itemId}" tidak ada di katalog. Contoh valid: elixir, jampasir, batutempa, kapsulpet, makananpet, berlian.`,
      );
    }
    const qty = rawQty ? parsePositiveIntStrict(rawQty.trim(), `item ${itemId}`) : 1;
    rewards.items[itemId] = qty;
  }
}

function splitKeyValueToken(token: string): { key: string; value: string } | null {
  const sepIndex = token.search(/[:=]/);
  if (sepIndex <= 0) return null;
  const key = token.slice(0, sepIndex).trim().toLowerCase();
  const value = token.slice(sepIndex + 1).trim();
  if (!key || !value) return null;
  return { key, value };
}

/** Mem-parsing argumen pembuatan kode event SuperAdmin menjadi payload terstruktur. */
export function parseCreateGlobalRedeemArgs(
  args: readonly string[],
  createdBy: string,
): CreateGlobalRedeemInput {
  const rawCode = (args[0] ?? "").trim().toUpperCase();
  if (!rawCode || !CODE_REGEX.test(rawCode) || RESERVED_SUBCOMMANDS.has(rawCode)) {
    throw new AppUserError(
      "Kode event harus 3-24 karakter huruf/angka (_ atau -). Contoh: .koderedeem buat WEEKEND26 preset:weekend",
    );
  }

  let baseRewards = createEmptyRewards();
  const overrideFlags: {
    limit?: number;
    money?: bigint;
    points?: number;
    xp?: number;
    crates: Partial<Record<CrateType, number>>;
    items: Record<string, number>;
  } = { crates: {}, items: {} };

  let isMystery = false;
  let scope: GlobalRedeemScope = "ALL";
  let targetTenantCode: string | null = null;
  let minLevel = GLOBAL_REDEEM_DEFAULT_MIN_LEVEL;
  let maxClaims = GLOBAL_REDEEM_DEFAULT_MAX_CLAIMS;
  let durationMs: number | null = GLOBAL_REDEEM_DEFAULT_DURATION_MS;
  let autoBroadcast = true;
  let useHidetag = true;

  for (const rawToken of args.slice(1)) {
    const trimmed = rawToken.trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();

    if (lower === "mystery" || lower === "acak") {
      isMystery = true;
      continue;
    }
    if (lower === "nobc" || lower === "nobroadcast" || lower === "silent") {
      autoBroadcast = false;
      continue;
    }
    if (lower === "bc" || lower === "broadcast") {
      autoBroadcast = true;
      continue;
    }
    if (lower === "nohidetag") {
      useHidetag = false;
      continue;
    }
    if (lower === "hidetag") {
      useHidetag = true;
      continue;
    }

    const kv = splitKeyValueToken(trimmed);
    if (!kv) {
      throw new AppUserError(
        `Argumen "${trimmed}" tidak dikenal. Gunakan format kunci:nilai, misal preset:weekend limit:10 uang:2jt kuota:100 durasi:24j.`,
      );
    }

    const { key, value } = kv;
    const valLower = value.toLowerCase();
    switch (key) {
      case "preset":
      case "paket": {
        const presetId = normalizePresetAlias(value);
        if (!presetId) {
          throw new AppUserError(
            `Preset "${value}" tidak dikenal. Pilihan: sapa, weekend, kompensasi, sultan, mystery.`,
          );
        }
        const preset = GLOBAL_REDEEM_PRESETS[presetId];
        baseRewards = cloneRewards(preset.rewards);
        if (preset.isMystery) isMystery = true;
        break;
      }
      case "mode":
        if (valLower === "mystery" || valLower === "acak") isMystery = true;
        else if (valLower === "pasti" || valLower === "tetap") isMystery = false;
        else throw new AppUserError(`Mode "${value}" tidak dikenal. Pilih: pasti atau mystery.`);
        break;
      case "limit":
        overrideFlags.limit = parsePositiveIntStrict(value, "limit", true);
        break;
      case "uang":
      case "money":
      case "duit": {
        if (value === "0") {
          overrideFlags.money = 0n;
        } else {
          const parsedMoney = parsePositiveBigIntMoneyInput(value);
          if (parsedMoney === null) {
            throw new AppUserError(`Nominal uang "${value}" tidak valid. Contoh: 500rb, 2jt, 1.5jt.`);
          }
          overrideFlags.money = parsedMoney;
        }
        break;
      }
      case "poin":
      case "point":
        overrideFlags.points = parsePositiveIntStrict(value, "poin", true);
        break;
      case "xp":
      case "exp":
        overrideFlags.xp = parsePositiveIntStrict(value, "xp", true);
        break;
      case "peti":
      case "crate":
        parseCrateEntries(value, { ...createEmptyRewards(), crates: overrideFlags.crates });
        break;
      case "item":
      case "items":
        parseItemEntries(value, { ...createEmptyRewards(), items: overrideFlags.items });
        break;
      case "target":
      case "scope":
      case "grup":
        if (valLower === "all" || valLower === "global" || valLower === "semua") {
          scope = "ALL";
          targetTenantCode = null;
        } else if (valLower === "nonglobal") {
          scope = "NON_GLOBAL";
          targetTenantCode = null;
        } else {
          scope = "GROUP";
          targetTenantCode = value.trim().toUpperCase();
        }
        break;
      case "kuota":
      case "quota":
      case "klaim":
        maxClaims = parsePositiveIntStrict(value, "kuota");
        break;
      case "durasi":
      case "ttl":
      case "expired":
        durationMs = parseGlobalRedeemDurationMs(value);
        break;
      case "minlv":
      case "minlevel":
      case "lv":
        minLevel = parsePositiveIntStrict(value, "minlv", true);
        break;
      case "bc":
      case "broadcast":
        if (valLower === "on" || valLower === "ya" || valLower === "true") autoBroadcast = true;
        else if (valLower === "off" || valLower === "tidak" || valLower === "false") autoBroadcast = false;
        else throw new AppUserError(`Nilai bc "${value}" harus on atau off.`);
        break;
      case "hidetag":
        if (valLower === "on" || valLower === "ya" || valLower === "true") useHidetag = true;
        else if (valLower === "off" || valLower === "tidak" || valLower === "false") useHidetag = false;
        else throw new AppUserError(`Nilai hidetag "${value}" harus on atau off.`);
        break;
      default:
        throw new AppUserError(`Opsi "${key}" tidak dikenal.`);
    }
  }

  const rewards: GlobalRedeemRewards = {
    limit: overrideFlags.limit ?? baseRewards.limit,
    money: overrideFlags.money ?? baseRewards.money,
    points: overrideFlags.points ?? baseRewards.points,
    xp: overrideFlags.xp ?? baseRewards.xp,
    crates: { ...baseRewards.crates, ...overrideFlags.crates },
    items: { ...baseRewards.items, ...overrideFlags.items },
  };

  if (!isMystery && !hasAnyReward(rewards)) {
    throw new AppUserError(
      "Tentukan minimal satu hadiah atau preset. Contoh: .koderedeem buat WEEKEND26 preset:weekend",
    );
  }

  return {
    code: rawCode,
    createdBy,
    scope,
    targetTenantCode,
    rewards,
    isMystery,
    minLevel,
    maxClaims,
    durationMs,
    autoBroadcast,
    useHidetag,
  };
}
