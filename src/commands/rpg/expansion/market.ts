import { rpgExpansionService } from "../../../services/rpg/rpgExpansion.service";
import {
  MAX_STOCK_BUY_LOTS_PER_TX,
  MAX_STOCK_LOTS_PER_TICKER,
  MAX_STOCK_PORTFOLIO_VALUE,
  STOCK_DIVIDEND_MAX_DAYS,
  STOCK_DIVIDEND_RATE_BPS,
} from "../../../services/rpg/rpgExpansionCatalog";
import type { CommandContext } from "../../../types/command";
import {
  formatCompactRupiah,
  formatRemainingDuration,
  formatRupiah,
} from "../../../utils/currency";
import {
  uiBoldField,
  uiBullet,
  uiDivider,
  uiField,
  uiHeader,
  uiQuickNav,
  uiSection,
  uiUsage,
} from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { WEALTH_TAX_DESCRIPTION } from "../../formatters/wealthTax.formatter";
import { ensureActiveGroup, resolveSender, tagOf, formatPct } from "./expansionContext";

const DIVIDEND_PCT_LABEL = (STOCK_DIVIDEND_RATE_BPS / 100).toFixed(1).replace(".", ",");

function formatMarketRegime(regime: string | undefined): string {
  if (regime === "bull") return "Naik (Bullish)";
  if (regime === "bear") return "Turun (Bearish)";
  return "Stabil";
}

export async function handleSaham(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const overview = rpgExpansionService.getStockMarketOverview();
  const { session } = overview;
  const lines = overview.quotes.map((q) => {
    const trendTag = q.changePercent > 0 ? "[NAIK]" : q.changePercent < 0 ? "[TURUN]" : "[STABIL]";
    const shockTag = q.shocked === "pump" ? " RALLY" : q.shocked === "crash" ? " KOREKSI" : "";
    return [
      `• *${q.ticker}* (${q.name})${shockTag}`,
      `  *${formatCompactRupiah(q.lotPrice)}*/lot ${trendTag} (${formatPct(q.changePercent)})`,
    ].join("\n");
  });

  const statusHeaderLines = session.isOpen
    ? [
        uiField("Status", `BUKA (${session.openTimeLabel})`),
        uiField("Update", `${formatRemainingDuration(overview.nextRefreshMs)} lagi (1 lot = 100 lbr)`),
        uiField("Sesi Tutup", `${formatRemainingDuration(session.nextTransitionMs)} lagi`),
      ]
    : [
        uiField("Status", `TUTUP (${session.openTimeLabel})`),
        uiField("Harga Beku", `Buka ${formatRemainingDuration(session.nextTransitionMs)} lagi`),
      ];

  await context.reply(
    [
      uiHeader("BURSA SAHAM LOKAL"),
      ...statusHeaderLines,
      uiField("Tren Pasar", formatMarketRegime(overview.quotes[0]?.regime)),
      uiField("Biaya Beli/Jual", "1% flat (0,5% bursa + 0,5% pajak Kas Negara)"),
      uiField("Aturan Jual", "Bebas jual kapan saja saat jam bursa · Jeda 20 detik"),
      uiField(
        "Dividen",
        `${DIVIDEND_PCT_LABEL}%/hari (nilai dasar), ditabung maks *${String(STOCK_DIVIDEND_MAX_DAYS)} hari*`,
      ),
      uiField(
        "Batas",
        `Maks ${MAX_STOCK_BUY_LOTS_PER_TX.toLocaleString("id-ID")}/beli · ${MAX_STOCK_LOTS_PER_TICKER.toLocaleString("id-ID")}/emiten · Porto ${formatCompactRupiah(MAX_STOCK_PORTFOLIO_VALUE)}`,
      ),
      uiDivider(),
      lines.join("\n\n"),
      uiQuickNav([".belisaham <kode> <lot>", ".jualsaham <kode> <lot|all>", ".dividensaham", ".portofolio"]),
      ...(!session.isOpen ? ["_Pasar Kripto (.crypto) tetap aktif 24 jam._"] : []),
    ].join("\n"),
  );
}

export async function handleBeliSaham(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const ticker = context.args[0];
  const rawLots = context.args[1];
  const lots = rawLots ? Number.parseInt(rawLots, 10) : NaN;
  if (!ticker || !Number.isInteger(lots) || lots <= 0) {
    context.markFailed?.("rejected");
    await context.reply(uiUsage("BELI SAHAM", ".belisaham <kode> <lot>", [".belisaham BBCA 5"]));
    return;
  }

  try {
    const sender = await resolveSender(context);
    const res = await rpgExpansionService.buyStock(context.chatJid, sender, ticker, lots);
    const taxPart = res.treasuryTax ?? res.feeAmount / 2n;
    const brokerPart = res.brokerFee ?? res.feeAmount - taxPart;
    await context.reply(
      [
        uiHeader("ORDER BELI SAHAM"),
        uiField("Investor", tagOf(sender)),
        uiBoldField("Emiten", `${res.quote.ticker} (${res.quote.name})`),
        uiField("Jumlah", `${String(res.lots)} lot @ ${formatRupiah(res.quote.lotPrice)}`),
        uiField("Nilai Saham", formatRupiah(res.grossMoney)),
        uiField("Biaya & Pajak (1%)", `+${formatRupiah(res.feeAmount)} (Bursa ${formatRupiah(brokerPart)} · Kas ${formatRupiah(taxPart)})`),
        uiBoldField("Total Bayar", `-${formatRupiah(res.totalMoney)}`),
        uiField("Kepemilikan", `${String(res.remainingLots)} lot (Avg ${formatRupiah(res.avgPrice)})`),
        uiField("Dompet", formatRupiah(res.currentMoney)),
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    context.markFailed?.("error");
    await context.reply(formatUserSafeError(error, "Gagal membeli saham."));
  }
}

export async function handleJualSaham(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const ticker = context.args[0];
  const rawLots = context.args[1]?.trim().toLowerCase();
  if (!ticker || !rawLots) {
    context.markFailed?.("rejected");
    await context.reply(uiUsage("JUAL SAHAM", ".jualsaham <kode> <lot|all>", [".jualsaham BBCA all"]));
    return;
  }
  const lotsOrAll: number | "all" =
    rawLots === "all" || rawLots === "semua" ? "all" : Number.parseInt(rawLots, 10);

  try {
    const sender = await resolveSender(context);
    const res = await rpgExpansionService.sellStock(context.chatJid, sender, ticker, lotsOrAll);
    const pnl = res.realizedPnl ?? 0n;
    const pnlLabel = pnl >= 0n ? `+${formatRupiah(pnl)}` : formatRupiah(pnl);
    const taxPart = res.treasuryTax ?? res.feeAmount / 2n;
    const brokerPart = res.brokerFee ?? res.feeAmount - taxPart;
    const autoDivNet = res.autoDividendNet ?? 0n;
    await context.reply(
      [
        uiHeader("ORDER JUAL SAHAM"),
        uiField("Investor", tagOf(sender)),
        uiBoldField("Emiten", `${res.quote.ticker} (${res.quote.name})`),
        uiField("Terjual", `${String(res.lots)} lot @ ${formatRupiah(res.quote.lotPrice)}`),
        uiField("Nilai Kotor", formatRupiah(res.grossMoney)),
        uiField("Biaya & Pajak (1%)", `-${formatRupiah(res.feeAmount)} (Bursa ${formatRupiah(brokerPart)} · Kas ${formatRupiah(taxPart)})`),
        uiBoldField("Hasil Jual", `+${formatRupiah(res.totalMoney)}`),
        ...(autoDivNet > 0n
          ? [uiBoldField("Auto-Cair Dividen", `+${formatRupiah(autoDivNet)} (${String(res.autoDividendDays ?? 1)} hari, bersih PPh 10%)`)]
          : []),
        uiField("Laba/Rugi", pnlLabel),
        uiField("Sisa Lot", `${String(res.remainingLots)} lot`),
        uiField("Dompet", formatRupiah(res.currentMoney)),
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    context.markFailed?.("error");
    await context.reply(formatUserSafeError(error, "Gagal menjual saham."));
  }
}

export async function handleDividenSaham(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const res = await rpgExpansionService.claimStockDividend(context.chatJid, sender);
    const tickerLines = res.eligibleTickers.map((item) =>
      uiBullet(`${item.ticker} (${String(item.lots)} lot · ${String(item.days)} hari): +${formatCompactRupiah(item.dividend)}`),
    );
    await context.reply(
      [
        uiHeader("DIVIDEN SAHAM"),
        uiField("Investor", tagOf(sender)),
        uiField("Basis Nilai Dasar", formatCompactRupiah(res.eligibleMarketValue)),
        uiDivider(),
        uiSection(`Rincian (${DIVIDEND_PCT_LABEL}%/hari · maks ${String(STOCK_DIVIDEND_MAX_DAYS)} hari)`),
        ...tickerLines,
        uiDivider(),
        uiField("Dividen Kotor", `+${formatRupiah(res.grossDividend)}`),
        uiField("PPh Dividen (10% ke Kas Negara)", `-${formatRupiah(res.dividendTax)}`),
        uiBoldField("Dividen Bersih", `+${formatRupiah(res.dividendMoney)}`),
        ...(res.ineligibleTickers.length > 0
          ? [uiField("Belum 24 jam", res.ineligibleTickers.join(", "))]
          : []),
        ...(res.autoWealthTaxPaid > 0n
          ? [uiField("Pajak Kekayaan", `-${formatRupiah(res.autoWealthTaxPaid)} (${WEALTH_TAX_DESCRIPTION})`)]
          : []),
        uiField("Dompet", formatRupiah(res.currentMoney)),
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    context.markFailed?.("error");
    await context.reply(formatUserSafeError(error, "Gagal mengklaim dividen saham."));
  }
}
