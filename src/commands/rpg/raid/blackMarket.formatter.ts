import type {
  BlackMarketOverviewResult,
  BuyBuffBatchResult,
  UseBuffBatchResult,
} from "../../../services/rpg/raidFarmBuffBounty.service";
import { formatCompactRupiah, formatRemainingDuration, formatRupiah } from "../../../utils/currency";
import { uiBoldField, uiBullet, uiDivider, uiField, uiHeader, uiQuickNav, uiSection } from "../../../utils/mobileUi";

export function formatBlackMarketOverviewMessage(ov: BlackMarketOverviewResult): string {
  const lines = ov.items.map((item, idx) => {
    const activeNote =
      item.activeRemainingMs > 0
        ? ` · Aktif ${formatRemainingDuration(item.activeRemainingMs)}`
        : "";
    return [
      `• *${String(idx + 1)}. ${item.spec.label}* (${item.spec.id})`,
      `  • Harga: *${formatCompactRupiah(item.spec.price)}* · Tas: ${String(item.ownedQty)}${activeNote}`,
      `  • Efek: ${item.spec.effect}`,
    ].join("\n");
  });

  return [
    uiHeader("BLACK MARKET BUFF"),
    uiBoldField("Dompet", formatCompactRupiah(ov.currentMoney)),
    uiDivider(),
    lines.join("\n\n"),
    uiQuickNav([".belibuff <kode|all> [jml]", ".gunakan <kode|all>", ".buffaktif"]),
  ].join("\n");
}

export function formatBuyBuffMessage(res: BuyBuffBatchResult): string {
  if (res.items.length === 1 && res.items[0]) {
    const single = res.items[0];
    return [
      uiHeader("PEMBELIAN BLACK MARKET"),
      uiBoldField("Item", `${single.spec.label} x${String(single.quantity)}`),
      uiField("Total", `-${formatRupiah(res.totalCost)}`),
      uiField("Stok Tas", String(single.ownedAfter)),
      uiField("Dompet", formatRupiah(res.currentMoney)),
      "",
      uiQuickNav([`.gunakan ${single.spec.id} ${String(single.quantity)}`]),
    ].join("\n");
  }

  const itemLines = res.items.map((item) =>
    uiBullet(
      `*${item.spec.label}* x${String(item.quantity)} (${formatCompactRupiah(item.subtotalCost)}) | Tas: ${String(item.ownedAfter)}`,
    ),
  );

  return [
    uiHeader("BELI PAKET BLACK MARKET"),
    ...itemLines,
    uiBoldField("Total", `-${formatRupiah(res.totalCost)}`),
    uiField("Dompet", formatRupiah(res.currentMoney)),
    "",
    uiQuickNav([".gunakan all"]),
  ].join("\n");
}

export function formatBuffAktifMessage(ov: BlackMarketOverviewResult): string {
  const active = ov.items.filter((i) => i.activeRemainingMs > 0);
  const stocked = ov.items.filter((i) => i.ownedQty > 0);

  return [
    uiHeader("STATUS BUFF AKTIF"),
    `Aktif: *${String(active.length)}* buff | Stok Tas: *${String(stocked.reduce((sum, s) => sum + s.ownedQty, 0))}* item`,
    "",
    uiSection("Sedang Aktif"),
    ...(active.length > 0
      ? active.map((a) =>
          uiBullet(`*${a.spec.label}* (*${formatRemainingDuration(a.activeRemainingMs)}*): ${a.spec.effect}`),
        )
      : [uiBullet("_Belum ada buff aktif._")]),
    "",
    uiSection("Stok Buff di Tas"),
    ...(stocked.length > 0
      ? stocked.map((s) => uiBullet(`*${s.spec.label}* (${s.spec.id}): x${String(s.ownedQty)}`))
      : [uiBullet("_Kosong. Cek .blackmarket._")]),
    "",
    uiQuickNav([".gunakan <kode> [jml|all]", ".gunakan all", ".blackmarket"]),
  ].join("\n");
}

export function formatUseBuffMessage(res: UseBuffBatchResult, target: string): string {
  if (res.activated.length === 1 && target !== "all" && res.activated[0]) {
    const entry = res.activated[0];
    const capNote = entry.reachedCap ? " *(Batas Max 6 jam)*" : "";
    return [
      uiHeader("BUFF DIAKTIFKAN"),
      uiBoldField("Item", `${entry.spec.label} x${String(entry.usedCount)}`),
      uiField("Efek", entry.spec.effect),
      uiField("Durasi Aktif", `*${formatRemainingDuration(entry.activeRemainingMs)}*${capNote}`),
      uiField("Sisa di Tas", String(entry.remainingOwned)),
    ].join("\n");
  }

  const lines = res.activated.map((entry) => {
    const capTag = entry.reachedCap ? " [MAX]" : "";
    return uiBullet(
      `*${entry.spec.label}* x${String(entry.usedCount)} -> *${formatRemainingDuration(entry.activeRemainingMs)}*${capTag} (Sisa: ${String(entry.remainingOwned)})`,
    );
  });

  return [
    uiHeader("SEMUA BUFF DIAKTIFKAN"),
    ...lines,
    ...(res.skippedMaxed.length > 0
      ? [`_Dilewati (sudah max 6 jam): ${res.skippedMaxed.map((s) => s.label).join(", ")}_`]
      : []),
  ].join("\n");
}
