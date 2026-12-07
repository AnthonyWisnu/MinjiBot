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
import { uiBullet, uiDivider, uiHeader, uiQuickNav } from "../../utils/mobileUi";

function formatSourceLabel(source: CryptoMarketOverview["source"] | undefined): string {
  if (source === "indodax") return "Indodax Real-Time (IDR)";
  if (source === "coingecko") return "CoinGecko Real-Time (IDR)";
  if (source === "cache") return "Cache Harga Real-Time";
  return "Referensi Pasar";
}

/** Memformat daftar pasar kripto real-time dan aturan trading terbaru. */
export function formatCryptoMarketMessage(overview: CryptoMarketOverview): string {
  return [
    uiHeader("PASAR KRIPTO REAL-TIME 24 JAM"),
    `Sumber: *${formatSourceLabel(overview.source)}* · Refresh ${formatRemainingDuration(Math.max(1_000, overview.nextRefreshMs))} lagi`,
    `Aturan: Min order *${formatCompactRupiah(MIN_CRYPTO_ORDER_IDR)}* · Hold min *3 jam* per batch (FIFO) · Maks posisi *${formatCompactRupiah(MAX_CRYPTO_PORTFOLIO_VALUE)}*`,
    "Biaya beli flat *1%* · Pajak jual flat *1%* (tanpa pajak laba, jeda order 5 menit)",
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

/** Memformat rincian portofolio kripto beserta status kematangan hold 3 jam per koin. */
export function formatCryptoPortfolioMessage(portfolio: CryptoPortfolioSummary): string {
  const itemLines =
    portfolio.items.length > 0
      ? portfolio.items.map((item) => {
          const unitText = formatCryptoUnits(item.unitsMicro);
          const lockNote =
            item.lockedUnitsMicro > 0n
              ? ` | Siap jual: ${formatCryptoUnits(item.matureUnitsMicro)}, terkunci 3j: ${formatCryptoUnits(item.lockedUnitsMicro)} (${formatRemainingDuration(item.nextUnlockInMs)})`
              : " | Siap dijual";
          return uiBullet(
            `*${item.symbol}*: ${unitText} unit · *${formatRupiah(item.marketValue)}*${lockNote}`,
          );
        })
      : [uiBullet("Belum ada koin. Beli mulai Rp 100 rb lewat .crypto buy <koin> <unit|500rb>.")];

  return [
    uiHeader("PORTOFOLIO KRIPTO REAL-TIME"),
    `Nilai kripto: *${formatRupiah(portfolio.totalValue)}* / ${formatCompactRupiah(MAX_CRYPTO_PORTFOLIO_VALUE)}`,
    `Dompet: ${formatRupiah(portfolio.moneyBalance)}`,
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

  if (trade.action === "buy") {
    return [
      "*[ BELI KRIPTO BERHASIL ]*",
      `Aset: ${qtyText} ${trade.symbol} @ ${priceText}`,
      `Nilai koin: ${formatRupiah(trade.grossMoney)}`,
      `Pajak beli flat (1% ke Kas Grup): +${formatRupiah(trade.feeAmount)}`,
      `Total dibayar: ${formatRupiah(trade.totalMoney)}`,
      `Hold minimum: 3 jam (khusus batch ini)`,
      `Kepemilikan: ${holdText} ${trade.symbol} | Dompet: ${formatRupiah(trade.currentMoney)}`,
    ].join("\n");
  }

  const pnlStr =
    trade.realizedPnl !== undefined && trade.realizedPnl !== null
      ? ` (Laba/rugi bersih: ${trade.realizedPnl >= 0n ? `+${formatRupiah(trade.realizedPnl)}` : formatRupiah(trade.realizedPnl)})`
      : "";

  return [
    "*[ JUAL KRIPTO BERHASIL ]*",
    `Aset: ${qtyText} ${trade.symbol} @ ${priceText}`,
    `Nilai kotor: ${formatRupiah(trade.grossMoney)}`,
    `Pajak jual flat (1% ke Kas Grup): -${formatRupiah(trade.feeAmount)}`,
    `Diterima bersih: +${formatRupiah(trade.totalMoney)}${pnlStr}`,
    `Sisa koin: ${holdText} ${trade.symbol} | Dompet: ${formatRupiah(trade.currentMoney)}`,
  ].join("\n");
}
