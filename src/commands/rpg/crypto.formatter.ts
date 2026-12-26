import {
  formatCryptoPriceIdr,
  formatCryptoUnits,
  MAX_CRYPTO_PORTFOLIO_VALUE,
  MIN_CRYPTO_ORDER_IDR,
  type CryptoMarketOverview,
  type CryptoPortfolioSummary,
  type CryptoTradeResult,
} from "../../services/rpg/cryptoMarket.service";
import { formatCompactRupiah, formatRemainingDuration, formatRupiah } from "../../utils/currency";
import { uiBoldField, uiBullet, uiDivider, uiField, uiHeader, uiQuickNav } from "../../utils/mobileUi";

function formatSourceLabel(source: CryptoMarketOverview["source"] | undefined): string {
  if (source === "indodax") return "Indodax Real-Time (IDR Bid/Ask)";
  if (source === "coingecko") return "CoinGecko Real-Time (IDR)";
  if (source === "cache") return "Cache Harga Real-Time";
  return "Referensi Pasar";
}

/** Memformat daftar pasar kripto real-time dan aturan trading terbaru. */
export function formatCryptoMarketMessage(overview: CryptoMarketOverview): string {
  return [
    uiHeader("PASAR KRIPTO REAL-TIME 24 JAM"),
    uiField("Sumber", formatSourceLabel(overview.source)),
    uiField("Refresh", `${formatRemainingDuration(Math.max(1_000, overview.nextRefreshMs))} lagi`),
    uiField(
      "Aturan",
      `Min *${formatCompactRupiah(MIN_CRYPTO_ORDER_IDR)}* · Bebas jual kapan saja · Maks *${formatCompactRupiah(MAX_CRYPTO_PORTFOLIO_VALUE)}*`,
    ),
    uiField("Biaya Beli/Jual", "1% flat (0,5% bursa + 0,5% pajak Kas Negara) · Jeda 20 detik"),
    uiDivider(),
    overview.quotes
      .map((quote) => {
        const sign = quote.changePercent > 0 ? "+" : "";
        return uiBullet(
          `*${quote.symbol}* (${quote.name}): *${formatCryptoPriceIdr(quote.priceMicroIdr)}* (${sign}${String(quote.changePercent)}% 24j)`,
        );
      })
      .join("\n\n"),
    uiQuickNav([
      ".crypto buy <koin> <unit|nominal>",
      ".crypto sell <koin> <unit|all>",
      ".crypto portofolio",
    ]),
  ].join("\n");
}

/** Memformat rincian portofolio kripto real-time. */
export function formatCryptoPortfolioMessage(portfolio: CryptoPortfolioSummary): string {
  const itemLines =
    portfolio.items.length > 0
      ? portfolio.items.map((item) => {
          const unitText = formatCryptoUnits(item.unitsMicro);
          return [
            uiBullet(`*${item.symbol}*: ${unitText} unit`),
            `  Nilai: *${formatRupiah(item.marketValue)}* · [SIAP JUAL]`,
          ].join("\n");
        })
      : [
          uiBullet(
            `Belum ada koin. Mulai beli dari ${formatCompactRupiah(MIN_CRYPTO_ORDER_IDR)} lewat *.crypto buy <koin> <unit|500rb>*.`,
          ),
        ];

  return [
    uiHeader("PORTOFOLIO KRIPTO REAL-TIME"),
    uiBoldField(
      "Nilai Kripto",
      `${formatRupiah(portfolio.totalValue)} / ${formatCompactRupiah(MAX_CRYPTO_PORTFOLIO_VALUE)}`,
    ),
    uiField("Dompet", formatRupiah(portfolio.moneyBalance)),
    uiDivider(),
    ...itemLines,
    uiQuickNav([
      ".crypto market",
      ".crypto buy <koin> <unit|500rb>",
      ".crypto sell <koin> <unit|all>",
    ]),
  ].join("\n");
}

/** Memformat bukti transaksi pembelian atau penjualan kripto pecahan. */
export function formatCryptoTradeMessage(trade: CryptoTradeResult): string {
  const qtyText = formatCryptoUnits(trade.unitsMicro);
  const priceText = formatCryptoPriceIdr(trade.unitPriceMicroIdr);
  const holdText = formatCryptoUnits(trade.newHoldingMicro);
  const taxPart = trade.treasuryTax ?? trade.feeAmount / 2n;
  const brokerPart = trade.brokerFee ?? trade.feeAmount - taxPart;

  if (trade.action === "buy") {
    return [
      uiHeader("BELI KRIPTO BERHASIL"),
      uiBoldField("Aset", `${qtyText} ${trade.symbol}`),
      uiField("Harga Eksekusi", priceText),
      uiField("Nilai Koin", formatRupiah(trade.grossMoney)),
      uiField(
        "Biaya & Pajak (1%)",
        `+${formatRupiah(trade.feeAmount)} (Bursa ${formatRupiah(brokerPart)} · Kas ${formatRupiah(taxPart)})`,
      ),
      uiBoldField("Total Dibayar", `-${formatRupiah(trade.totalMoney)}`),
      uiField("Kepemilikan", `${holdText} ${trade.symbol} (siap dijual kapan saja)`),
      uiField("Dompet", formatRupiah(trade.currentMoney)),
    ].join("\n");
  }

  const pnlStr =
    trade.realizedPnl !== undefined && trade.realizedPnl !== null
      ? trade.realizedPnl >= 0n
        ? `+${formatRupiah(trade.realizedPnl)}`
        : formatRupiah(trade.realizedPnl)
      : null;

  return [
    uiHeader("JUAL KRIPTO BERHASIL"),
    uiBoldField("Aset", `${qtyText} ${trade.symbol}`),
    uiField("Harga Eksekusi", priceText),
    uiField("Nilai Kotor", formatRupiah(trade.grossMoney)),
    uiField(
      "Biaya & Pajak (1%)",
      `-${formatRupiah(trade.feeAmount)} (Bursa ${formatRupiah(brokerPart)} · Kas ${formatRupiah(taxPart)})`,
    ),
    uiBoldField("Diterima Bersih", `+${formatRupiah(trade.totalMoney)}`),
    ...(pnlStr ? [uiField("Laba/Rugi Bersih", pnlStr)] : []),
    uiField("Sisa Koin", `${holdText} ${trade.symbol}`),
    uiField("Dompet", formatRupiah(trade.currentMoney)),
  ].join("\n");
}
