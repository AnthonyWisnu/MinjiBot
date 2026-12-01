import { rpgExpansionService } from "../../../services/rpg/rpgExpansion.service";
import {
  MAX_STOCK_BUY_LOTS_PER_TX,
  MAX_STOCK_LOTS_PER_TICKER,
  MAX_STOCK_PORTFOLIO_VALUE,
} from "../../../services/rpg/rpgExpansionCatalog";
import type { CommandContext } from "../../../types/command";
import {
  formatCompactRupiah,
  formatRemainingDuration,
  formatRupiah,
} from "../../../utils/currency";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { WEALTH_TAX_DESCRIPTION } from "../../formatters/wealthTax.formatter";
import { ensureActiveGroup, resolveSender, tagOf, formatPct } from "./expansionContext";

export async function handleSaham(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const overview = rpgExpansionService.getStockMarketOverview();
  const { session } = overview;
  const lines = overview.quotes.map((q) => {
    const trend = q.changePercent > 0 ? "▲" : q.changePercent < 0 ? "▼" : "•";
    const shockTag = q.shocked === "pump" ? " RALLY" : q.shocked === "crash" ? " KOREKSI" : "";
    return [
      `*${q.ticker}*, ${q.name}${shockTag}`,
      `  └ ${trend} *${formatCompactRupiah(q.lotPrice)}*/lot (${formatPct(q.changePercent)})`,
    ].join("\n");
  });

  const statusHeaderLines = session.isOpen
    ? [
        `│ Status      : BUKA (${session.openTimeLabel})`,
        `│ Update Acak : ${formatRemainingDuration(overview.nextRefreshMs)} lagi (1 lot = 100 lbr)`,
        `│ Sesi Tutup  : ${formatRemainingDuration(session.nextTransitionMs)} lagi`,
      ]
    : [
        `│ Status      : TUTUP (${session.openTimeLabel})`,
        `│ Harga Beku  : Harga penutupan (buka ${formatRemainingDuration(session.nextTransitionMs)} lagi)`,
      ];

  await context.reply(
    [
      "╭─〔 BURSA SAHAM LOKAL 〕─╮",
      ...statusHeaderLines,
      `│ Tren Pasar  : ${overview.quotes[0]?.regime ?? "sideways"}`,
      `│ Biaya Beli  : ${String(overview.buyFeePercent)}% · Dividen 0,4% per 7 hari`,
      `│ Pajak Jual  : ${String(overview.sellTaxPercent)}% (+10% laba)`,
      "│ Penyelesaian: 2 jam bursa aktif per lot",
      "│ Jeda Order  : 3 menit, pembelian maks 1.500 lot/emiten/hari",
      `│ Batas Beli  : Maks ${MAX_STOCK_BUY_LOTS_PER_TX.toLocaleString("id-ID")}/beli · ${MAX_STOCK_LOTS_PER_TICKER.toLocaleString("id-ID")}/emiten`,
      `│ Batas Porto : Maks ${formatCompactRupiah(MAX_STOCK_PORTFOLIO_VALUE)} total nilai saham`,
      "╰────────────────────────╯",
      "",
      ...lines,
      "",
      "*Perintah Cepat:*",
      "• `.belisaham <kode> <lot>`",
      "• `.jualsaham <kode> <lot|all>`",
      "• `.dividensaham` (lot ditahan 7 hari, pajak dividen 10%)",
      "• `.portofolio`",
      ...(!session.isOpen ? ["• _Pasar Kripto (`.crypto`) tetap aktif 24 jam!_"] : []),
    ].join("\n"),
  );
}

export async function handleBeliSaham(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const ticker = context.args[0];
  const rawLots = context.args[1];
  const lots = rawLots ? Number.parseInt(rawLots, 10) : NaN;
  if (!ticker || !Number.isInteger(lots) || lots <= 0) {
    await context.reply("Format: .belisaham <kode> <lot>\nContoh: .belisaham BBCA 5");
    return;
  }

  try {
    const sender = await resolveSender(context);
    const res = await rpgExpansionService.buyStock(context.chatJid, sender, ticker, lots);
    await context.reply(
      [
        "*── [ ORDER BELI SAHAM ] ──*",
        `Investor : ${tagOf(sender)}`,
        `Emiten     : *${res.quote.ticker}* (${res.quote.name})`,
        `Jumlah     : ${String(res.lots)} lot @ ${formatRupiah(res.quote.lotPrice)}`,
        `Nilai Saham: ${formatRupiah(res.grossMoney)}`,
        `Biaya Bursa: +${formatRupiah(res.feeAmount)} (1% ke Kas Grup)`,
        `Total Bayar: -${formatRupiah(res.totalMoney)}`,
        `Kepemilikan: ${String(res.remainingLots)} lot (Avg ${formatRupiah(res.avgPrice)})`,
        `Dompet     : ${formatRupiah(res.currentMoney)}`,
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membeli saham."));
  }
}

export async function handleJualSaham(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const ticker = context.args[0];
  const rawLots = context.args[1]?.trim().toLowerCase();
  if (!ticker || !rawLots) {
    await context.reply("Format: .jualsaham <kode> <lot|all>\nContoh: .jualsaham BBCA all");
    return;
  }
  const lotsOrAll: number | "all" =
    rawLots === "all" || rawLots === "semua" ? "all" : Number.parseInt(rawLots, 10);

  try {
    const sender = await resolveSender(context);
    const res = await rpgExpansionService.sellStock(context.chatJid, sender, ticker, lotsOrAll);
    const pnl = res.realizedPnl ?? 0n;
    const pnlLabel = pnl >= 0n ? `+${formatRupiah(pnl)}` : formatRupiah(pnl);
    const exchangeFee = res.exchangeFee ?? res.feeAmount;
    const capitalGainTax = res.capitalGainTax ?? 0n;
    await context.reply(
      [
        "*── [ ORDER JUAL SAHAM ] ──*",
        `Investor: ${tagOf(sender)}`,
        `Emiten     : *${res.quote.ticker}* (${res.quote.name})`,
        `Terjual    : ${String(res.lots)} lot @ ${formatRupiah(res.quote.lotPrice)}`,
        `Nilai Kotor: ${formatRupiah(res.grossMoney)}`,
        `Pajak Bursa: -${formatRupiah(exchangeFee)} (ke Kas Grup)`,
        ...(capitalGainTax > 0n
          ? [`Pajak Laba : -${formatRupiah(capitalGainTax)} (10% profit ke Kas Grup)`]
          : []),
        `Diterima   : +${formatRupiah(res.totalMoney)}`,
        `Laba/Rugi  : ${pnlLabel}`,
        `Sisa Lot   : ${String(res.remainingLots)} lot`,
        `Dompet     : ${formatRupiah(res.currentMoney)}`,
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menjual saham."));
  }
}

export async function handleDividenSaham(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const res = await rpgExpansionService.claimStockDividend(context.chatJid, sender);
    const tickerLines = res.eligibleTickers.map(
      (item) => `- ${item.ticker} (${String(item.lots)} lot): +${formatCompactRupiah(item.dividend)}`,
    );
    await context.reply(
      [
        "*[ DIVIDEN SAHAM MINGGUAN ]*",
        `Investor: ${tagOf(sender)}`,
        `Portofolio layak (tahan >= 7 hari): ${formatCompactRupiah(res.eligibleMarketValue)}`,
        "",
        "Rincian per emiten (0,4% per 7 hari):",
        ...tickerLines,
        `Dividen kotor: +${formatRupiah(res.dividendMoney)}`,
        `Pajak dividen (10% ke Kas Grup): -${formatRupiah(res.dividendTax)}`,
        ...(res.ineligibleTickers.length > 0
          ? [`Belum 7 hari (dilewati): ${res.ineligibleTickers.join(", ")}`]
          : []),
        ...(res.autoWealthTaxPaid > 0n
          ? [`AutoTax: -${formatRupiah(res.autoWealthTaxPaid)} (${WEALTH_TAX_DESCRIPTION})`]
          : []),
        `Dompet: ${formatRupiah(res.currentMoney)}`,
        "Klaim berikutnya: 7 hari lagi",
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengklaim dividen saham."));
  }
}
