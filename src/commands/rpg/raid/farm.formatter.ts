import {
  type CommodityQuote,
  FARM_CROP_CATALOG,
  FARM_WATER_SPEEDUP_PERCENT,
  type FarmOverviewResult,
  type HarvestFarmResult,
  type PlantCropResult,
  type SellHarvestResult,
  type WaterFarmResult,
} from "../../../services/rpg/raidFarmBuffBounty.service";
import { formatCompactRupiah, formatRemainingDuration, formatRupiah } from "../../../utils/currency";
import { uiBoldField, uiBullet, uiDivider, uiField, uiHeader, uiQuickNav, uiSection } from "../../../utils/mobileUi";

export function formatFarmOverviewMessage(ov: FarmOverviewResult): string {
  const plotLines =
    ov.plots.length > 0
      ? ov.plots.map((p, idx) => {
          const status = p.ready
            ? "*SIAP PANEN*"
            : `${formatRemainingDuration(p.remainingMs)}${p.watered ? " [Disiram]" : ""}`;
          return uiBullet(`${String(idx + 1)}. *${p.label}*: ${status}`);
        })
      : [uiBullet("_Semua petak kosong. Tanam lewat .tanam <bibit>._")];

  const harvestLines =
    ov.harvest.length > 0
      ? [
          uiDivider(),
          uiSection("Gudang Hasil Panen"),
          ...ov.harvest.map((h) =>
            uiBullet(`${h.label} x${String(h.qty)} (~${formatCompactRupiah(h.subtotal)})`),
          ),
        ]
      : [];

  const seedLines = FARM_CROP_CATALOG.map((c, idx) =>
    uiBullet(`${String(idx + 1)}. *${c.label}* (${c.id}): *${formatCompactRupiah(c.seedPrice)}* · ${String(c.growMinutes)}m · Min Lv.${String(c.minLevel)}`),
  );

  return [
    uiHeader("LADANG KOMODITAS"),
    uiField("Petak", `${String(ov.plots.length)} / ${String(ov.maxPlots)} terisi · Silo maks 60/jenis`),
    uiBoldField("Gudang Estimasi", formatCompactRupiah(ov.estimatedSellTotal)),
    uiDivider(),
    uiSection("Petak Tanam"),
    ...plotLines,
    ...harvestLines,
    uiDivider(),
    uiSection("Katalog Bibit"),
    ...seedLines,
    uiQuickNav([".tanam <bibit> [jml]", ".siram", ".panenladang", ".pasarharga", ".jualsemua"]),
  ].join("\n");
}

export function formatPlantCropMessage(res: PlantCropResult): string {
  return [
    uiHeader("TANAM BIBIT BERHASIL"),
    uiBoldField("Bibit", `${res.crop.label} x${String(res.plantedCount)} petak`),
    uiField("Biaya", `-${formatRupiah(res.totalCost)}`),
    uiField("Waktu Panen", `${String(res.crop.growMinutes)} menit (.siram -${String(FARM_WATER_SPEEDUP_PERCENT)}%)`),
    uiField("Petak", `${String(res.usedPlots)} / ${String(res.maxPlots)}`),
    uiField("Dompet", formatRupiah(res.currentMoney)),
  ].join("\n");
}

export function formatWaterFarmMessage(res: WaterFarmResult): string {
  return [
    uiHeader("LADANG DISIRAM"),
    uiBoldField("Petak Disiram", `${String(res.wateredCount)} petak`),
    uiField("Efek", `Sisa waktu tumbuh dipercepat *${String(FARM_WATER_SPEEDUP_PERCENT)}%*`),
    uiField("Bonus", `+${String(res.xpGained)} XP`),
  ].join("\n");
}

export function formatHarvestFarmMessage(res: HarvestFarmResult): string {
  const items = Object.entries(res.yielded).map(([id, qty]) => {
    const label = FARM_CROP_CATALOG.find((c) => c.id === id)?.label ?? id;
    return uiBullet(`${label}: *+${String(qty)} unit*`);
  });

  return [
    uiHeader("PANEN LADANG BERHASIL"),
    uiBoldField("Petak Dipanen", `${String(res.harvestedPlots)} petak`),
    ...items,
    uiField("Bonus", `+${String(res.xpGained)} XP`),
    "",
    uiQuickNav([".pasarharga", ".jualsemua"]),
  ].join("\n");
}

export function formatCommodityMarketMessage(
  quotes: CommodityQuote[],
  nextRefreshMs: number,
): string {
  const lines = quotes.map((q, idx) => {
    const sign = q.changePercent > 0 ? "+" : "";
    const tag = q.changePercent > 0 ? "[NAIK]" : q.changePercent < 0 ? "[TURUN]" : "[STABIL]";
    return `${String(idx + 1)}. *${q.crop.label}* (${q.crop.id}): *${formatCompactRupiah(q.price)}* ${tag} (${q.trend} ${sign}${String(q.changePercent)}%)`;
  });

  return [
    uiHeader("PASAR KOMODITAS LIVE"),
    uiField("Update Acak", `${formatRemainingDuration(nextRefreshMs)} lagi`),
    uiField("Pajak Pasar", "1% saat .jualsemua"),
    "",
    ...lines,
    "",
    uiQuickNav([".jualsemua", ".ladang"]),
  ].join("\n");
}

export function formatSellAllHarvestMessage(res: SellHarvestResult): string {
  const lines = res.itemsSold.map((item) =>
    uiBullet(`${item.label} x${String(item.qty)} = ${formatCompactRupiah(item.subtotal)}`),
  );
  const bonusParts: string[] = [];
  if (res.chaBonusPercent > 0) bonusParts.push(`CHA +${String(res.chaBonusPercent)}%`);
  if (res.buffBonusPercent > 0) bonusParts.push(`Jimat Cuan +${String(res.buffBonusPercent)}%`);

  return [
    uiHeader("PENJUALAN KOMODITAS"),
    ...lines,
    ...(bonusParts.length > 0 ? [uiBoldField("Bonus Harga", bonusParts.join(" + "))] : []),
    ...(res.marketTaxAmount > 0n
      ? [uiField("Pajak Pasar", `-${formatRupiah(res.marketTaxAmount)} (1% ke Kas Grup)`)]
      : []),
    uiBoldField("Total Masuk", `+${formatRupiah(res.totalReceived)}`),
    uiField("Dompet", formatRupiah(res.currentMoney)),
  ].join("\n");
}
