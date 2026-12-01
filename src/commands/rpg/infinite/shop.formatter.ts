import {
  MAX_DAILY_SHOP_BATUTEMPA_BUY,
  MAX_DAILY_SHOP_BERLIAN_BUY,
  MAX_DAILY_SHOP_CRATE_BUY,
  type ShopBuyBatchResult,
  type ShopSellAllResult,
  type ShopSellAllScope,
} from "../../../services/rpg/rpgInfinite.service";
import type { ShopItemSpec } from "../../../services/rpg/rpgCatalog";
import { formatCompactRupiah, formatRupiah } from "../../../utils/currency";
import { uiBullet, uiDivider, uiHeader, uiQuickNav, uiSection } from "../../../utils/mobileUi";

export function formatShopCatalogMessage(catalog: readonly ShopItemSpec[]): string {
  const fmtBuy = (i: ShopItemSpec) =>
    uiBullet(`*${i.label}* (${i.id}): Beli *${formatCompactRupiah(i.buyPrice ?? 0n)}* · Jual ${formatCompactRupiah(i.sellPrice)}`);
  const supplies = catalog.filter((i) => i.category === "supply");
  const crates = catalog.filter((i) => i.category === "crate");
  const materials = catalog.filter(
    (i) => i.category === "material" || (i.category === "alchemy" && i.buyPrice !== null),
  );
  const sellOnly = catalog.filter((i) => i.buyPrice === null && i.category === "food");
  return [
    uiHeader("TOKO RPG SULTAN"),
    `Kuota Peti: maks ${String(MAX_DAILY_SHOP_CRATE_BUY)}/hari WIB`,
    `Katup Anti-Apes: maks ${String(MAX_DAILY_SHOP_BERLIAN_BUY)} Berlian & ${String(MAX_DAILY_SHOP_BATUTEMPA_BUY)} Batu Tempa/hari`,
    uiDivider(),
    uiSection("Kebutuhan & Pet"),
    ...supplies.map(fmtBuy),
    uiDivider(),
    uiSection("Peti Gacha (Item, XP & Peluang Pet)"),
    ...crates.map(fmtBuy),
    uiDivider(),
    uiSection("Material Crafting & Tempa"),
    ...materials.map(fmtBuy),
    uiDivider(),
    uiSection("Hasil Panen & Masak (Jual Saja)"),
    ...sellOnly.map((i) => uiBullet(`${i.id} (${i.label}): ${formatCompactRupiah(i.sellPrice)}`)),
    uiQuickNav([".shop buy <kode> [jml]", ".shop sell <kode> [jml|all]", ".shop sellall [bahan|all]"]),
  ].join("\n");
}

export function formatShopBuyReceipt(res: ShopBuyBatchResult): string {
  if (res.items.length === 1 && res.items[0]) {
    const s = res.items[0];
    return [
      "*[ PEMBELIAN BERHASIL ]*",
      `Item: ${String(s.quantity)}x ${s.itemLabel}`,
      `Total Bayar: ${formatRupiah(res.totalMoney)}`,
      `Stok Kamu: ${String(s.remainingQty)} | Dompet: ${formatRupiah(res.currentMoney)}`,
    ].join("\n");
  }
  const lines = res.items.map(
    (entry) => `- *${entry.itemLabel}* x${String(entry.quantity)} (${formatCompactRupiah(entry.subtotalMoney)}) | Stok: ${String(entry.remainingQty)}`,
  );
  return [
    "*[ PEMBELIAN TOKO MULTI-ITEM ]*",
    ...lines,
    `Total Bayar: -${formatRupiah(res.totalMoney)}`,
    `Sisa Dompet: ${formatRupiah(res.currentMoney)}`,
  ].join("\n");
}

export function formatShopSellAllReceipt(res: ShopSellAllResult, scope: ShopSellAllScope): string {
  const lines = res.itemsSold.map(
    (entry) => `- ${entry.itemLabel} x${String(entry.quantity)} = +${formatCompactRupiah(entry.subtotalMoney)}`,
  );
  const safeNote =
    scope === "food"
      ? "Info: Bahan crafting, potion, pakan/ramuan pet, dan peti tetap aman. Pakai .shop sellall bahan untuk jual material."
      : "Info: Potion, pakan/ramuan pet, buff, dan peti tetap aman di tas.";
  return [
    "*[ JUAL MASSAL TOKO BERHASIL ]*",
    ...lines,
    `Total Item: ${String(res.totalQuantity)} unit | Hasil Jual: +${formatRupiah(res.totalMoney)}`,
    `Dompet: ${formatRupiah(res.currentMoney)}`,
    safeNote,
  ].join("\n");
}
