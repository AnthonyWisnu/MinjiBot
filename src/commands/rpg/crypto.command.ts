import { identityResolverService } from "../../services/identity/identityResolver.service";
import { cryptoMarketService } from "../../services/rpg/cryptoMarket.service";
import { MAX_CRYPTO_UNITS_PER_COIN, MAX_CRYPTO_UNITS_PER_TX } from "../../services/rpg/crypto/crypto.constants";
import { formatSellTaxTierLabel } from "../../services/rpg/dynamicMarket.engine";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { formatRemainingDuration, formatRupiah } from "../../utils/currency";
import { uiBullet, uiDivider, uiHeader, uiQuickNav } from "../../utils/mobileUi";
import { formatUserSafeError } from "../../utils/userSafeError";

async function handleCrypto(context: CommandContext): Promise<void> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah ini hanya bisa digunakan di grup aktif.");
    return;
  }
  const sub = (context.args[0] ?? "market").toLowerCase();
  if (["market", "harga", "list"].includes(sub)) {
    const overview = cryptoMarketService.getMarketOverview();
    await context.reply([
      uiHeader("PASAR KRIPTO 24 JAM"),
      `Update harga: ${formatRemainingDuration(overview.nextRefreshMs)} lagi · Biaya beli ${String(overview.buyFeePercent)}%`,
      "Pajak jual: 15% (<2j), 8% (<6j), lalu 2% (+spread 2,5% saat RALLY/KOREKSI) + 10% laba",
      `Batas: Jeda 5m · maks 1.500/hari · ${String(MAX_CRYPTO_UNITS_PER_TX)}/tx · ${String(MAX_CRYPTO_UNITS_PER_COIN)}/koin`,
      uiDivider(),
      overview.quotes
        .map((quote) =>
          uiBullet(
            `*${quote.symbol}* (${quote.name}): *${formatRupiah(quote.price)}* (${quote.changePercent > 0 ? "+" : ""}${String(quote.changePercent)}%)`,
          ),
        )
        .join("\n\n"),
      uiQuickNav([".crypto buy <koin> <unit>", ".crypto sell <koin> <unit|all>", ".crypto portofolio"]),
    ].join("\n"));
    return;
  }
  const senderJid = await identityResolverService.resolveCanonicalUserJid(
    context.socket, context.chatJid, context.senderUserJid, context.senderAltJids,
  );
  if (["portofolio", "porto", "aset", "wallet"].includes(sub)) {
    const portfolio = await cryptoMarketService.getPortfolio(context.chatJid, senderJid);
    await context.reply([
      uiHeader("PORTOFOLIO KRIPTO"),
      `Nilai kripto: *${formatRupiah(portfolio.totalValue)}*`,
      `Dompet: ${formatRupiah(portfolio.moneyBalance)}`,
      uiDivider(),
      ...(portfolio.items.length > 0
        ? portfolio.items.map((item) => uiBullet(`*${item.symbol}*: ${String(item.units)} unit · ${formatRupiah(item.marketValue)}`))
        : [uiBullet("Belum ada koin.")]),
    ].join("\n"));
    return;
  }
  if (["buy", "beli", "sell", "jual"].includes(sub)) {
    const symbol = context.args[1];
    const raw = (context.args[2] ?? "").toLowerCase();
    const selling = sub === "sell" || sub === "jual";
    const all = selling && (raw === "all" || raw === "semua");
    const units = /^\d+$/.test(raw) ? Number(raw) : NaN;
    if (!symbol || (!all && (!Number.isSafeInteger(units) || units <= 0))) {
      await context.reply("Gunakan .crypto buy <koin> <unit> atau .crypto sell <koin> <unit|all>.");
      return;
    }
    try {
      const trade = selling
        ? await cryptoMarketService.sellCrypto(context.chatJid, senderJid, symbol, all ? "all" : units)
        : await cryptoMarketService.buyCrypto(context.chatJid, senderJid, symbol, units);
      if (!selling) {
        await context.reply([
          "*[ BELI KRIPTO BERHASIL ]*",
          `Aset: ${String(trade.units)} ${trade.symbol} @ ${formatRupiah(trade.unitPrice)}`,
          `Nilai koin: ${formatRupiah(trade.grossMoney)}`,
          `Biaya bursa (1% ke Kas Grup): +${formatRupiah(trade.feeAmount)}`,
          `Total dibayar: ${formatRupiah(trade.totalMoney)}`,
          `Kepemilikan: ${String(trade.newHolding)} ${trade.symbol} | Saldo dompet: ${formatRupiah(trade.currentMoney)}`,
        ].join("\n"));
        return;
      }
      const exchangeFee = trade.exchangeFee ?? trade.feeAmount;
      const cgt = trade.capitalGainTax ?? 0n;
      const taxLabel = formatSellTaxTierLabel(trade.sellTaxBps, trade.sellTaxTier);
      const pnlStr =
        trade.realizedPnl !== undefined && trade.realizedPnl !== null
          ? ` (Laba bersih: ${trade.realizedPnl >= 0n ? `+${formatRupiah(trade.realizedPnl)}` : formatRupiah(trade.realizedPnl)})`
          : "";
      await context.reply([
        "*[ JUAL KRIPTO BERHASIL ]*",
        `Aset: ${String(trade.units)} ${trade.symbol} @ ${formatRupiah(trade.unitPrice)}`,
        `Nilai kotor: ${formatRupiah(trade.grossMoney)}`,
        `Pajak bursa (${taxLabel}): -${formatRupiah(exchangeFee)}`,
        ...(cgt > 0n ? [`Pajak laba (10% CGT): -${formatRupiah(cgt)}`] : []),
        `Diterima bersih: +${formatRupiah(trade.totalMoney)}${pnlStr}`,
        `Sisa koin: ${String(trade.newHolding)} ${trade.symbol} | Saldo dompet: ${formatRupiah(trade.currentMoney)}`,
      ].join("\n"));
    } catch (error: unknown) {
      await context.reply(formatUserSafeError(error, "Gagal memproses transaksi kripto."));
    }
    return;
  }
  await context.reply("Gunakan .crypto market, buy, sell, atau portofolio.");
}

export const cryptoCommand: CommandDefinition = {
  name: "crypto", aliases: ["kripto"], execute: handleCrypto,
};
