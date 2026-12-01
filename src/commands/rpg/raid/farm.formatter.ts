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

export function formatFarmOverviewMessage(ov: FarmOverviewResult): string {
  const plotLines =
    ov.plots.length > 0
      ? ov.plots.map((p, idx) => {
          const branch = idx === ov.plots.length - 1 ? "└" : "├";
          const status = p.ready
            ? "*SIAP PANEN!*"
            : `${formatRemainingDuration(p.remainingMs)}${p.watered ? " [Disiram]" : ""}`;
          return `  ${branch} ${String(idx + 1)}. *${p.label}* — ${status}`;
        })
      : ["  _Semua petak kosong. Tanam lewat `.tanam <bibit>`!_"];

  const harvestLines =
    ov.harvest.length > 0
      ? [
          "",
          "*Gudang Hasil Panen:*",
          ...ov.harvest.map((h, idx) => {
            const branch = idx === ov.harvest.length - 1 ? "└" : "├";
            return `  ${branch} ${h.label} x${String(h.qty)} (~${formatCompactRupiah(h.subtotal)})`;
          }),
        ]
      : [];

  const seedLines = FARM_CROP_CATALOG.map((c, idx) =>
    [
      `*${String(idx + 1)}. ${c.label}* (\`${c.id}\`)`,
      `  └ Bibit *${formatCompactRupiah(c.seedPrice)}* | ${String(c.growMinutes)}m | Min Lv.${String(c.minLevel)}`,
    ].join("\n"),
  );

  return [
    "*[ LADANG KOMODITAS ]*",
    `Petak: ${String(ov.plots.length)} / ${String(ov.maxPlots)} terisi`,
    "Kapasitas Silo: maks 60 pcs per jenis tanaman",
    `Gudang: *${formatCompactRupiah(ov.estimatedSellTotal)}* (estimasi jual)`,
    "",
    "*Petak Tanam:*",
    ...plotLines,
    ...harvestLines,
    "",
    "*Katalog Bibit:*",
    ...seedLines,
    "",
    "Perintah: .tanam <bibit> [jml] | .siram | .panenladang",
    "Pasar: .pasarharga | .jualsemua",
  ].join("\n");
}

export function formatPlantCropMessage(res: PlantCropResult): string {
  return [
    "*── [ TANAM BIBIT BERHASIL ] ──*",
    `Bibit      : *${res.crop.label}* x${String(res.plantedCount)} petak`,
    `Biaya      : -${formatRupiah(res.totalCost)}`,
    `Waktu Panen: ${String(res.crop.growMinutes)} menit (ketik *.siram* untuk -${String(FARM_WATER_SPEEDUP_PERCENT)}% waktu!)`,
    `Petak      : ${String(res.usedPlots)} / ${String(res.maxPlots)}`,
    `Dompet     : ${formatRupiah(res.currentMoney)}`,
  ].join("\n");
}

export function formatWaterFarmMessage(res: WaterFarmResult): string {
  return [
    "*── [ LADANG DISIRAM ] ──*",
    `Petak Disiram : *${String(res.wateredCount)} petak*`,
    `Efek          : Sisa waktu tumbuh dipercepat *${String(FARM_WATER_SPEEDUP_PERCENT)}%*!`,
    `Bonus         : +${String(res.xpGained)} XP`,
  ].join("\n");
}

export function formatHarvestFarmMessage(res: HarvestFarmResult): string {
  const items = Object.entries(res.yielded).map(([id, qty]) => {
    const label = FARM_CROP_CATALOG.find((c) => c.id === id)?.label ?? id;
    return `• ${label} : *+${String(qty)} unit*`;
  });

  return [
    "*── [ PANEN LADANG BERHASIL ] ──*",
    `Petak Dipanen : *${String(res.harvestedPlots)} petak*`,
    ...items,
    `Bonus         : +${String(res.xpGained)} XP`,
    "",
    "Cek harga pasar di *.pasarharga* lalu jual saat tinggi lewat *.jualsemua*!",
  ].join("\n");
}

export function formatCommodityMarketMessage(
  quotes: CommodityQuote[],
  nextRefreshMs: number,
): string {
  const lines = quotes.map((q, idx) => {
    const arrow = q.changePercent > 0 ? "▲" : q.changePercent < 0 ? "▼" : "•";
    const sign = q.changePercent > 0 ? "+" : "";
    return [
      `*${String(idx + 1)}. ${q.crop.label}* (\`${q.crop.id}\`)`,
      `  └ ${arrow} *${formatCompactRupiah(q.price)}* (${q.trend} ${sign}${String(q.changePercent)}%)`,
    ].join("\n");
  });

  return [
    "╭─〔 PASAR KOMODITAS LIVE 〕─╮",
    `│ Update Acak : ${formatRemainingDuration(nextRefreshMs)} lagi`,
    "│ Pajak Pasar : 1% saat .jualsemua",
    "╰───────────────────────────╯",
    "",
    ...lines,
    "",
    "*Perintah Cepat:*",
    "• `.jualsemua` | `.ladang`",
  ].join("\n");
}

export function formatSellAllHarvestMessage(res: SellHarvestResult): string {
  const lines = res.itemsSold.map(
    (item) => `• ${item.label} x${String(item.qty)} = ${formatCompactRupiah(item.subtotal)}`,
  );
  const bonusParts: string[] = [];
  if (res.chaBonusPercent > 0) bonusParts.push(`CHA +${String(res.chaBonusPercent)}%`);
  if (res.buffBonusPercent > 0) bonusParts.push(`Jimat Cuan +${String(res.buffBonusPercent)}%`);

  return [
    "*── [ PENJUALAN KOMODITAS ] ──*",
    ...lines,
    ...(bonusParts.length > 0 ? [`Bonus Harga : *${bonusParts.join(" + ")}*`] : []),
    ...(res.marketTaxAmount > 0n
      ? [`Pajak Pasar : -${formatRupiah(res.marketTaxAmount)} (1% ke Kas Grup)`]
      : []),
    `Total Masuk : *+${formatRupiah(res.totalReceived)}*`,
    `Dompet      : ${formatRupiah(res.currentMoney)}`,
  ].join("\n");
}
