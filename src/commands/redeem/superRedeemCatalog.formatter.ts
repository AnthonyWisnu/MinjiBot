import type { GlobalRedeemCode } from "@prisma/client";

import {
  CRATE_LABELS,
  formatRewardLines,
  GLOBAL_REDEEM_PRESETS,
  VALID_CRATE_TYPES,
} from "../../services/redeem/globalRedeem.catalog";
import type { GlobalRedeemRewards } from "../../services/redeem/globalRedeem.types";
import { SHOP_CATALOG } from "../../services/rpg/catalogs/coreShop.catalog";
import { formatRemainingDuration } from "../../utils/currency";
import { uiBoldField, uiBullet, uiDivider, uiField, uiHeader, uiSection } from "../../utils/mobileUi";

/** Mengembalikan template form murni agar mudah disalin (Copy) & diedit di WhatsApp HP. */
export function formatSuperRedeemCopyForm(): string {
  return [
    ".koderedeem",
    "kode: GANTIKODE",
    "uang: 5jt",
    "poin: 500",
    "xp: 0",
    "limit: 10",
    "peti: uncommon 1",
    "item: -",
    "kuota: 50",
    "minlv: 3",
    "durasi: 24j",
    "target: all",
  ].join("\n");
}

/** Menampilkan daftar lengkap ID Peti, Item RPG valid, dan Preset untuk Super Owner. */
export function formatSuperRedeemCatalogReply(): string {
  const presetLines = Object.values(GLOBAL_REDEEM_PRESETS).map((p) =>
    uiBullet(`*${p.id}*: ${p.summary}`),
  );
  const crateLines = VALID_CRATE_TYPES.map((c) => uiBullet(`*${c}*: ${CRATE_LABELS[c]}`));

  const groupedIds = (category: string) =>
    SHOP_CATALOG.filter((item) => item.category === category)
      .map((item) => item.id)
      .join(", ");

  return [
    uiHeader("KATALOG HADIAH KODE REDEEM"),
    uiSection("Preset Paket (.koderedeem buat KODE preset:nama)"),
    ...presetLines,
    uiSection("ID Peti / Crate (peti: nama qty)"),
    ...crateLines,
    uiSection("ID Item RPG (item: nama qty)"),
    uiBullet(uiField("Alkemis", groupedIds("alchemy"))),
    uiBullet(uiField("Supply", groupedIds("supply"))),
    uiBullet(uiField("Material", groupedIds("material"))),
    uiBullet(uiField("Makanan", groupedIds("food"))),
    uiDivider(),
    "Cara mudah tanpa ngetik panjang:",
    uiBullet(".koderedeem wizard (dipandu langkah demi langkah)"),
    uiBullet(".koderedeem form (salin template siap edit)"),
  ].join("\n");
}

export function formatGlobalCodeEditedReply(
  record: GlobalRedeemCode,
  rewards: GlobalRedeemRewards,
  now = new Date(),
): string {
  const expText = record.expiresAt
    ? record.expiresAt.getTime() > now.getTime()
      ? `${formatRemainingDuration(record.expiresAt.getTime() - now.getTime())} lagi`
      : "Kedaluwarsa"
    : "Permanen";
  return [
    uiHeader("KODE REDEEM DIPERBARUI"),
    uiBoldField("Kode", record.code),
    uiField("Status", record.isActive ? "Aktif" : "Nonaktif"),
    uiField("Kuota", `${String(record.claimedCount)}/${String(record.maxClaims)}`),
    uiField("Min Level", record.minLevel > 0 ? `Lv.${String(record.minLevel)}+` : "Bebas"),
    uiField("Sisa Waktu", expText),
    uiSection("Hadiah Terbaru"),
    ...formatRewardLines(rewards, record.isMystery),
    uiDivider(),
    `Ketik *.koderedeem bc ${record.code}* jika ingin menyiarkan ulang ke grup target.`,
  ].join("\n");
}
