import { liveCryptoService } from "../../../services/info/liveCrypto.service";
import { rpgExpansionService } from "../../../services/rpg/rpgExpansion.service";
import type { CommandContext } from "../../../types/command";
import { formatCompactRupiah } from "../../../utils/currency";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveGroup, formatPct, resolveSender, tagOf } from "./expansionContext";

export async function handlePortofolio(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const pf = await rpgExpansionService.getFullPortfolio(context.chatJid, sender);
    const stockLines =
      pf.stocks.length > 0
        ? pf.stocks.map(
            (s) =>
              `- *${s.ticker}*: ${String(s.lots)} lot | Nilai ${formatCompactRupiah(s.marketValue)} (${formatPct(s.pnlPercent)})`,
          )
        : ["Belum ada saham. Lihat .saham"];

    await context.reply(
      [
        "╭─〔 PORTOFOLIO KEKAYAAN 〕─╮",
        `│ Investor  : ${tagOf(sender)}`,
        `│ Net Worth : *${formatCompactRupiah(pf.netWorth)}*`,
        "╰──────────────────────────╯",
        "",
        "*Rincian Aset:*",
        `  ├ Dompet   : ${formatCompactRupiah(pf.moneyBalance)}`,
        `  ├ Bank     : ${formatCompactRupiah(pf.bankBalance)}`,
        `  ├ Deposito : ${formatCompactRupiah(pf.depositoValue)}`,
        `  ├ Saham    : ${formatCompactRupiah(pf.totalStocksValue)}`,
        `  ├ Kripto   : ${formatCompactRupiah(pf.totalCryptoValue)}`,
        `  ├ Properti : ${formatCompactRupiah(pf.totalPropertyValue)} (${String(pf.totalPropertyOwned)} unit)`,
        `  └ Kartu    : ${String(pf.uniqueCards)} unik (${String(pf.totalCardCopies)} lbr)`,
        "",
        "*Kepemilikan Saham:*",
        ...stockLines,
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membuka portofolio."));
  }
}

export async function handleHargaKripto(context: CommandContext): Promise<void> {
  try {
    const query = context.argsText.trim();
    const tickers = await liveCryptoService.getPrices(query);
    const lines = tickers.map((t, idx) => {
      const trend = t.change24h > 0 ? "▲" : t.change24h < 0 ? "▼" : "•";
      const idrText =
        t.idr >= 1 ? `Rp ${Math.round(t.idr).toLocaleString("id-ID")}` : `Rp ${t.idr.toFixed(6)}`;
      const usdText =
        t.usd >= 1
          ? `$${t.usd.toLocaleString("en-US", { maximumFractionDigits: 2 })}`
          : `$${t.usd.toFixed(6)}`;
      return [
        `*${String(idx + 1)}. ${t.symbol}*, ${t.name}`,
        `  ├ IDR : *${idrText}*`,
        `  └ USD : ${usdText} (${trend} ${formatPct(t.change24h)} 24j)`,
      ].join("\n");
    });

    await context.reply(
      [
        "╭─〔 HARGA KRIPTO LIVE 〕─╮",
        "│ Sumber: CoinGecko Real-Time",
        "╰────────────────────────╯",
        "",
        ...lines,
        "",
        "*Cek Koin:* `.hargakripto <btc|eth|sol|doge|ton|pepe|sui>`",
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengambil harga kripto live."));
  }
}
