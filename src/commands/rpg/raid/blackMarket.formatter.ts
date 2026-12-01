import type {
  BlackMarketOverviewResult,
  BuyBuffBatchResult,
  UseBuffBatchResult,
} from "../../../services/rpg/raidFarmBuffBounty.service";
import { formatCompactRupiah, formatRemainingDuration, formatRupiah } from "../../../utils/currency";

export function formatBlackMarketOverviewMessage(ov: BlackMarketOverviewResult): string {
  const lines = ov.items.map((item, idx) => {
    const statusLine =
      item.activeRemainingMs > 0
        ? `  ├ Status : *AKTIF* (${formatRemainingDuration(item.activeRemainingMs)})`
        : null;
    return [
      `*${String(idx + 1)}. ${item.spec.label}* (\`${item.spec.id}\`)`,
      `  ├ Harga  : *${formatCompactRupiah(item.spec.price)}* | Tas: ${String(item.ownedQty)}`,
      ...(statusLine ? [statusLine] : []),
      `  └ Efek   : ${item.spec.effect}`,
    ].join("\n");
  });

  return [
    "╭─〔 BLACK MARKET BUFF 〕─╮",
    `│ Dompet : *${formatCompactRupiah(ov.currentMoney)}*`,
    "╰────────────────────────╯",
    "",
    ...lines,
    "",
    "*Perintah Cepat:*",
    "• `.belibuff <kode> [jml]` | `.belibuff all [jml]`",
    "• `.belibuff jamukuat 2 perisaibaja 2`",
    "• `.gunakan <kode> [jml|all]` | `.gunakan all` | `.buffaktif`",
  ].join("\n");
}

export function formatBuyBuffMessage(res: BuyBuffBatchResult): string {
  if (res.items.length === 1 && res.items[0]) {
    const single = res.items[0];
    return [
      "*── [ PEMBELIAN BLACK MARKET ] ──*",
      `Item      : *${single.spec.label}* x${String(single.quantity)}`,
      `Total     : -${formatRupiah(res.totalCost)}`,
      `Stok Tas  : ${String(single.ownedAfter)}`,
      `Dompet    : ${formatRupiah(res.currentMoney)}`,
      "",
      `Aktifkan sekarang: *.gunakan ${single.spec.id} ${String(single.quantity)}*`,
    ].join("\n");
  }

  const itemLines = res.items.map(
    (item, idx) =>
      `  ${idx === res.items.length - 1 ? "└" : "├"} *${item.spec.label}* x${String(item.quantity)} (${formatCompactRupiah(item.subtotalCost)}) — Tas: ${String(item.ownedAfter)}`,
  );

  return [
    "*── [ BELI PAKET BLACK MARKET ] ──*",
    ...itemLines,
    `Total     : *-${formatRupiah(res.totalCost)}*`,
    `Dompet    : ${formatRupiah(res.currentMoney)}`,
    "",
    "Aktifkan semua sekaligus: *.gunakan all*",
  ].join("\n");
}

export function formatBuffAktifMessage(ov: BlackMarketOverviewResult): string {
  const active = ov.items.filter((i) => i.activeRemainingMs > 0);
  const stocked = ov.items.filter((i) => i.ownedQty > 0);

  return [
    "╭─〔 STATUS BUFF AKTIF 〕─╮",
    `│ Aktif    : *${String(active.length)}* buff`,
    `│ Stok Tas : *${String(stocked.reduce((sum, s) => sum + s.ownedQty, 0))}* item`,
    "╰────────────────────────╯",
    "",
    "*Sedang Aktif:*",
    ...(active.length > 0
      ? active.map((a) =>
          [
            `• *${a.spec.label}* — *${formatRemainingDuration(a.activeRemainingMs)}*`,
            `  └ ${a.spec.effect}`,
          ].join("\n"),
        )
      : ["  _Belum ada buff aktif._"]),
    "",
    "*Stok Buff di Tas:*",
    ...(stocked.length > 0
      ? stocked.map((s, idx) => {
          const branch = idx === stocked.length - 1 ? "└" : "├";
          return `  ${branch} *${s.spec.label}* (\`${s.spec.id}\`) : x${String(s.ownedQty)}`;
        })
      : ["  _Kosong. Kunjungi `.blackmarket`!_"]),
    "",
    "*Perintah Cepat:* `.gunakan <kode> [jml|all]` | `.gunakan all` | `.blackmarket`",
  ].join("\n");
}

export function formatUseBuffMessage(res: UseBuffBatchResult, target: string): string {
  if (res.activated.length === 1 && target !== "all" && res.activated[0]) {
    const entry = res.activated[0];
    const capNote = entry.reachedCap ? " *(Batas Max 6 jam)*" : "";
    return [
      "*── [ BUFF DIAKTIFKAN! ] ──*",
      `Item        : *${entry.spec.label}* x${String(entry.usedCount)}`,
      `Efek        : ${entry.spec.effect}`,
      `Durasi Aktif: *${formatRemainingDuration(entry.activeRemainingMs)}*${capNote}`,
      `Sisa di Tas : ${String(entry.remainingOwned)}`,
    ].join("\n");
  }

  const lines = res.activated.map((entry, idx) => {
    const branch = idx === res.activated.length - 1 ? "└" : "├";
    const capTag = entry.reachedCap ? " [MAX]" : "";
    return `  ${branch} *${entry.spec.label}* x${String(entry.usedCount)} -> *${formatRemainingDuration(entry.activeRemainingMs)}*${capTag} (Sisa: ${String(entry.remainingOwned)})`;
  });

  return [
    "*── [ SEMUA BUFF DIAKTIFKAN! ] ──*",
    ...lines,
    ...(res.skippedMaxed.length > 0
      ? [`_Dilewati (sudah max 6 jam): ${res.skippedMaxed.map((s) => s.label).join(", ")}_`]
      : []),
  ].join("\n");
}
