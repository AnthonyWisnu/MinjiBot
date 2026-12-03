import { SHOP_ITEM_MAP } from "../rpg/catalogs/coreShop.catalog";
import type { CrateType } from "../rpg/rpgState";
import { formatCompactRupiah, formatRemainingDuration } from "../../utils/currency";
import type { GlobalRedeemPresetId, GlobalRedeemRewards } from "./globalRedeem.types";

export const GLOBAL_REDEEM_DEFAULT_DURATION_MS = 24 * 60 * 60 * 1000;
export const GLOBAL_REDEEM_MAX_DURATION_MS = 90 * 24 * 60 * 60 * 1000;
export const GLOBAL_REDEEM_DEFAULT_MAX_CLAIMS = 100;
export const GLOBAL_REDEEM_DEFAULT_MIN_LEVEL = 3;

export const VALID_CRATE_TYPES: readonly CrateType[] = ["common", "uncommon", "mythic", "legendary"];

export const CRATE_LABELS: Record<CrateType, string> = {
  common: "Common Crate",
  uncommon: "Uncommon Crate",
  mythic: "Mythic Crate",
  legendary: "Legendary Crate",
};

export interface GlobalRedeemCaps {
  maxLimit: number;
  maxMoney: bigint;
  maxPoints: number;
  maxXp: number;
  maxCratePerType: number;
  maxItemPerId: number;
  maxClaims: number;
  maxMinLevel: number;
}

export const GLOBAL_FAIR_REDEEM_CAPS: GlobalRedeemCaps = {
  maxLimit: 100,
  maxMoney: 50_000_000n,
  maxPoints: 5_000,
  maxXp: 3_000,
  maxCratePerType: 3,
  maxItemPerId: 10,
  maxClaims: 1_000,
  maxMinLevel: 500,
};

export const NON_GLOBAL_REDEEM_CAPS: GlobalRedeemCaps = {
  maxLimit: 1_000,
  maxMoney: 10_000_000_000n,
  maxPoints: 100_000,
  maxXp: 100_000,
  maxCratePerType: 50,
  maxItemPerId: 500,
  maxClaims: 2_000,
  maxMinLevel: 500,
};

export interface GlobalRedeemPresetSpec {
  id: GlobalRedeemPresetId;
  summary: string;
  isMystery: boolean;
  rewards: GlobalRedeemRewards;
}

export const GLOBAL_REDEEM_PRESETS: Record<GlobalRedeemPresetId, GlobalRedeemPresetSpec> = {
  sapa: {
    id: "sapa",
    summary: "5 Limit, 200 Poin, Rp 500 rb, 1 Common Crate",
    isMystery: false,
    rewards: {
      limit: 5,
      money: 500_000n,
      points: 200,
      xp: 0,
      crates: { common: 1 },
      items: {},
    },
  },
  weekend: {
    id: "weekend",
    summary: "10 Limit, 300 Poin, 250 XP, Rp 2 Jt, 1 Uncommon Crate, 2 Pakan Pet",
    isMystery: false,
    rewards: {
      limit: 10,
      money: 2_000_000n,
      points: 300,
      xp: 250,
      crates: { uncommon: 1 },
      items: { makananpet: 2 },
    },
  },
  kompensasi: {
    id: "kompensasi",
    summary: "15 Limit, Rp 3 Jt, 1 Mythic Crate, 1 Elixir, 1 Jam Pasir",
    isMystery: false,
    rewards: {
      limit: 15,
      money: 3_000_000n,
      points: 0,
      xp: 0,
      crates: { mythic: 1 },
      items: { elixir: 1, jampasir: 1 },
    },
  },
  sultan: {
    id: "sultan",
    summary: "25 Limit, 500 XP, Rp 8 Jt, 1 Legendary Crate, 1 Batu Tempa, 1 Jam Pasir",
    isMystery: false,
    rewards: {
      limit: 25,
      money: 8_000_000n,
      points: 0,
      xp: 500,
      crates: { legendary: 1 },
      items: { batutempa: 1, jampasir: 1 },
    },
  },
  mystery: {
    id: "mystery",
    summary: "Hadiah acak 4 tier (Biasa, Langka, Epik, sampai Jackpot Sultan)",
    isMystery: true,
    rewards: {
      limit: 0,
      money: 0n,
      points: 0,
      xp: 0,
      crates: {},
      items: {},
    },
  },
};

export interface MysteryTierSpec {
  label: string;
  weight: number;
  rewards: GlobalRedeemRewards;
}

export const MYSTERY_REDEEM_TIERS: readonly MysteryTierSpec[] = [
  {
    label: "Tier Biasa",
    weight: 45,
    rewards: {
      limit: 8,
      money: 1_500_000n,
      points: 200,
      xp: 0,
      crates: { common: 1 },
      items: {},
    },
  },
  {
    label: "Tier Langka",
    weight: 30,
    rewards: {
      limit: 12,
      money: 3_000_000n,
      points: 350,
      xp: 100,
      crates: { uncommon: 1 },
      items: { kapsulpet: 1 },
    },
  },
  {
    label: "Tier Epik",
    weight: 18,
    rewards: {
      limit: 15,
      money: 5_000_000n,
      points: 500,
      xp: 250,
      crates: { mythic: 1 },
      items: { elixir: 1 },
    },
  },
  {
    label: "JACKPOT SULTAN",
    weight: 7,
    rewards: {
      limit: 25,
      money: 10_000_000n,
      points: 1_000,
      xp: 500,
      crates: { legendary: 1 },
      items: { batutempa: 1, jampasir: 1 },
    },
  },
];

export function normalizePresetAlias(raw: string): GlobalRedeemPresetId | null {
  const key = raw.trim().toLowerCase();
  if (key === "sapa" || key === "harian") return "sapa";
  if (key === "weekend" || key === "event") return "weekend";
  if (key === "kompensasi" || key === "mt" || key === "boss") return "kompensasi";
  if (key === "sultan") return "sultan";
  if (key === "mystery" || key === "acak") return "mystery";
  return null;
}

export function createEmptyRewards(): GlobalRedeemRewards {
  return {
    limit: 0,
    money: 0n,
    points: 0,
    xp: 0,
    crates: {},
    items: {},
  };
}

export function cloneRewards(rewards: GlobalRedeemRewards): GlobalRedeemRewards {
  return {
    limit: rewards.limit,
    money: rewards.money,
    points: rewards.points,
    xp: rewards.xp,
    crates: { ...rewards.crates },
    items: { ...rewards.items },
  };
}

export function parseRewardCratesMap(raw: unknown): Partial<Record<CrateType, number>> {
  const out: Partial<Record<CrateType, number>> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const crate of VALID_CRATE_TYPES) {
    const qty = (raw as Record<string, unknown>)[crate];
    if (typeof qty === "number" && Number.isInteger(qty) && qty > 0) {
      out[crate] = qty;
    }
  }
  return out;
}

export function parseRewardItemsMap(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (SHOP_ITEM_MAP.has(key) && typeof val === "number" && Number.isInteger(val) && val > 0) {
      out[key] = val;
    }
  }
  return out;
}

export function hasAnyReward(rewards: GlobalRedeemRewards): boolean {
  if (rewards.limit > 0 || rewards.money > 0n || rewards.points > 0 || rewards.xp > 0) {
    return true;
  }
  if (Object.values(rewards.crates).some((qty) => qty > 0)) return true;
  return Object.values(rewards.items).some((qty) => qty > 0);
}

/** Menggabungkan dua paket hadiah tanpa merusak objek sumber. */
export function mergeRewards(base: GlobalRedeemRewards, extra: GlobalRedeemRewards): GlobalRedeemRewards {
  const crates: Partial<Record<CrateType, number>> = { ...base.crates };
  for (const crate of VALID_CRATE_TYPES) {
    const add = extra.crates[crate] ?? 0;
    if (add > 0) crates[crate] = (crates[crate] ?? 0) + add;
  }

  const items: Record<string, number> = { ...base.items };
  for (const [id, add] of Object.entries(extra.items)) {
    if (add > 0) items[id] = (items[id] ?? 0) + add;
  }

  return {
    limit: base.limit + extra.limit,
    money: base.money + extra.money,
    points: base.points + extra.points,
    xp: base.xp + extra.xp,
    crates,
    items,
  };
}

/** Mengundi tier mystery secara berbobot menggunakan integer roll 1..100. */
export function pickMysteryTier(rollFn: (min: number, max: number) => number): MysteryTierSpec {
  const totalWeight = MYSTERY_REDEEM_TIERS.reduce((sum, tier) => sum + tier.weight, 0);
  const roll = rollFn(1, totalWeight);
  let cursor = 0;
  for (const tier of MYSTERY_REDEEM_TIERS) {
    cursor += tier.weight;
    if (roll <= cursor) {
      return tier;
    }
  }
  return {
    label: "Tier Biasa",
    weight: 45,
    rewards: {
      limit: 8,
      money: 1_500_000n,
      points: 200,
      xp: 0,
      crates: { common: 1 },
      items: {},
    },
  };
}

/** Memformat daftar hadiah menjadi baris singkat ramah layar HP 360dp. */
export function formatRewardLines(rewards: GlobalRedeemRewards, isMystery: boolean): string[] {
  const lines: string[] = [];
  if (isMystery) {
    lines.push("- Hadiah Mystery Acak (Tier Biasa s/d JACKPOT SULTAN)");
  }
  if (rewards.limit > 0) lines.push(`- +${String(rewards.limit)} Limit`);
  if (rewards.money > 0n) lines.push(`- +${formatCompactRupiah(rewards.money)}`);
  if (rewards.points > 0) lines.push(`- +${rewards.points.toLocaleString("id-ID")} Poin`);
  if (rewards.xp > 0) lines.push(`- +${rewards.xp.toLocaleString("id-ID")} XP`);

  for (const crate of VALID_CRATE_TYPES) {
    const qty = rewards.crates[crate] ?? 0;
    if (qty > 0) lines.push(`- +${String(qty)} ${CRATE_LABELS[crate]}`);
  }
  for (const [itemId, qty] of Object.entries(rewards.items)) {
    if (qty > 0) {
      const label = SHOP_ITEM_MAP.get(itemId)?.label ?? itemId;
      lines.push(`- +${String(qty)} ${label}`);
    }
  }
  return lines;
}

/** Ringkasan satu baris untuk daftar kode di .listkode / .koderedeem list. */
export function formatCompactRewardSummary(rewards: GlobalRedeemRewards, isMystery: boolean): string {
  const parts: string[] = [];
  if (isMystery) parts.push("Mystery Acak");
  if (rewards.limit > 0) parts.push(`+${String(rewards.limit)} Limit`);
  if (rewards.money > 0n) parts.push(`+${formatCompactRupiah(rewards.money)}`);
  if (rewards.points > 0) parts.push(`+${String(rewards.points)} Poin`);
  if (rewards.xp > 0) parts.push(`+${String(rewards.xp)} XP`);

  for (const crate of VALID_CRATE_TYPES) {
    const qty = rewards.crates[crate] ?? 0;
    if (qty > 0) parts.push(`+${String(qty)} ${CRATE_LABELS[crate]}`);
  }
  for (const [itemId, qty] of Object.entries(rewards.items)) {
    if (qty > 0) {
      const label = SHOP_ITEM_MAP.get(itemId)?.label ?? itemId;
      parts.push(`+${String(qty)} ${label}`);
    }
  }
  return parts.join(", ");
}

/** Menyusun isi pengumuman WhatsApp mobile-first 360dp untuk broadcast kode event. */
export function buildGlobalRedeemAnnouncementText(input: {
  code: string;
  rewards: GlobalRedeemRewards;
  isMystery: boolean;
  maxClaims: number;
  claimsUsed: number;
  minLevel: number;
  expiresAt: Date | null;
  scope: string;
  targetTenantCode: string | null;
  now?: Date;
}): string {
  const nowMs = (input.now ?? new Date()).getTime();
  const remainingClaims = Math.max(0, input.maxClaims - input.claimsUsed);
  const expText = input.expiresAt
    ? input.expiresAt.getTime() > nowMs
      ? `*${formatRemainingDuration(input.expiresAt.getTime() - nowMs)}* lagi`
      : "Segera berakhir"
    : "*Tanpa batas waktu*";
  const scopeNote =
    input.scope === "GROUP" && input.targetTenantCode
      ? `Khusus Grup *${input.targetTenantCode}*`
      : input.scope === "NON_GLOBAL"
        ? "Khusus Grup Non-Global"
        : "Semua Grup Aktif";

  const rewardLines = formatRewardLines(input.rewards, input.isMystery);
  return [
    "*[ EVENT KODE REDEEM SUPER OWNER ]*",
    "",
    `Kode: *${input.code}*`,
    `Berlaku: ${scopeNote}`,
    `Kuota Tersisa: *${String(remainingClaims)}/${String(input.maxClaims)} klaim* (1x per akun)`,
    `Syarat Level: ${input.minLevel > 1 ? `Minimal *Lv.${String(input.minLevel)}*` : "Semua level (Lv.1+)"}`,
    `Masa Aktif: ${expText}`,
    "",
    "*Hadiah:*",
    ...rewardLines,
    "",
    "Segera klaim di grup dengan ketik:",
    `.redeem ${input.code}`,
  ].join("\n");
}
