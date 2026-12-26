import { liveCryptoService } from "../../../services/info/liveCrypto.service";
import { rpgExpansionService } from "../../../services/rpg/rpgExpansion.service";
import type { CommandContext } from "../../../types/command";
import { formatCompactRupiah } from "../../../utils/currency";
import { uiBoldField, uiBullet, uiDivider, uiField, uiHeader, uiQuickNav, uiSection } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveGroup, formatPct, resolveSender, tagOf } from "./expansionContext";

export async function handlePortofolio(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const pf = await rpgExpansionService.getFullPortfolio(context.chatJid, sender);
    const stockLines =
      pf.stocks.length > 0
        ? pf.stocks.map((s) => {
            const divNote =
              s.pendingDividendGross && s.pendingDividendGross > 0n
                ? `\n  Dividen siap: +${formatCompactRupiah(s.pendingDividendGross)} (${String(s.pendingDividendDays ?? 1)} hari)`
                : "";
            return `${uiBullet(`*${s.ticker}*: ${String(s.lots)} lot · ${formatCompactRupiah(s.marketValue)} (${formatPct(s.pnlPercent)})`)}${divNote}`;
          })
        : [uiBullet("Belum ada saham. Lihat *.saham*")];

    await context.reply(
      [
        uiHeader("PORTOFOLIO KEKAYAAN"),
        uiField("Investor", tagOf(sender)),
        uiBoldField("Total Kekayaan", formatCompactRupiah(pf.netWorth)),
        uiDivider(),
        uiSection("Rincian Aset"),
        uiBullet(`Dompet: ${formatCompactRupiah(pf.moneyBalance)}`),
        uiBullet(`Bank: ${formatCompactRupiah(pf.bankBalance)}`),
        uiBullet(`Deposito: ${formatCompactRupiah(pf.depositoValue)}`),
        uiBullet(`Saham: ${formatCompactRupiah(pf.totalStocksValue)}`),
        uiBullet(`Kripto: ${formatCompactRupiah(pf.totalCryptoValue)}`),
        uiBullet(`Properti: ${formatCompactRupiah(pf.totalPropertyValue)} (${String(pf.totalPropertyOwned)} unit)`),
        uiBullet(`Kartu: ${String(pf.uniqueCards)} unik (${String(pf.totalCardCopies)} lbr)`),
        uiDivider(),
        uiSection("Kepemilikan Saham"),
        ...stockLines,
        uiQuickNav([".saham", ".deposito", ".networth"]),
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
      const tag = t.change24h > 0 ? "[NAIK]" : t.change24h < 0 ? "[TURUN]" : "[STABIL]";
      const idrText =
        t.idr >= 1 ? `Rp ${Math.round(t.idr).toLocaleString("id-ID")}` : `Rp ${t.idr.toFixed(6)}`;
      const usdText =
        t.usd >= 1
          ? `$${t.usd.toLocaleString("en-US", { maximumFractionDigits: 2 })}`
          : `$${t.usd.toFixed(6)}`;
      return [
        `*${String(idx + 1)}. ${t.symbol}* (${t.name}) ${tag}`,
        `  IDR: *${idrText}*`,
        `  USD: ${usdText} (${formatPct(t.change24h)} 24j)`,
      ].join("\n");
    });

    await context.reply(
      [
        uiHeader("HARGA KRIPTO TERKINI"),
        "Data pasar kripto terkini (IDR & USD)",
        uiDivider(),
        lines.join("\n\n"),
        uiQuickNav([".hargakripto <btc|eth|sol|doge|ton|pepe|sui>"]),
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengambil harga kripto live."));
  }
}
