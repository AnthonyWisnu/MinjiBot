import { identityResolverService } from "../../services/identity/identityResolver.service";
import {
  cryptoMarketService,
  parseCryptoAmountInput,
  parseDecimalToMicroUnits,
} from "../../services/rpg/cryptoMarket.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { formatUserSafeError } from "../../utils/userSafeError";
import {
  formatCryptoMarketMessage,
  formatCryptoPortfolioMessage,
  formatCryptoTradeMessage,
} from "./crypto.formatter";

const USAGE_BUY_SELL =
  "Format:\n• `.crypto buy <koin> <unit|nominal>` (contoh: `.crypto buy btc 0.002` atau `.crypto buy btc 500rb`)\n• `.crypto sell <koin> <unit|all>` (contoh: `.crypto sell btc 0.001` atau `.crypto sell btc all`)";

async function handleCrypto(context: CommandContext): Promise<void> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah ini hanya bisa digunakan di grup aktif.");
    return;
  }

  const sub = (context.args[0] ?? "market").toLowerCase();
  if (["market", "harga", "list"].includes(sub)) {
    try {
      const overview = await cryptoMarketService.getLiveMarketOverview(new Date(), false);
      await context.reply(formatCryptoMarketMessage(overview));
    } catch (error: unknown) {
      await context.reply(formatUserSafeError(error, "Gagal mengambil pasar kripto live."));
    }
    return;
  }

  const senderJid = await identityResolverService.resolveCanonicalUserJid(
    context.socket,
    context.chatJid,
    context.senderUserJid,
    context.senderAltJids,
  );

  if (["portofolio", "porto", "aset", "wallet"].includes(sub)) {
    try {
      const portfolio = await cryptoMarketService.getPortfolio(context.chatJid, senderJid);
      await context.reply(formatCryptoPortfolioMessage(portfolio));
    } catch (error: unknown) {
      await context.reply(formatUserSafeError(error, "Gagal membuka portofolio kripto."));
    }
    return;
  }

  if (["buy", "beli", "sell", "jual"].includes(sub)) {
    const symbol = context.args[1];
    const amountArgs = context.args.slice(2);
    const selling = sub === "sell" || sub === "jual";
    const firstArgLower = (amountArgs[0] ?? "").trim().toLowerCase();

    if (!symbol || amountArgs.length === 0) {
      await context.reply(USAGE_BUY_SELL);
      return;
    }

    try {
      if (!selling) {
        const parsedBuy = parseCryptoAmountInput(amountArgs);
        if (!parsedBuy) {
          await context.reply(USAGE_BUY_SELL);
          return;
        }
        const trade = await cryptoMarketService.buyCrypto(
          context.chatJid,
          senderJid,
          symbol,
          parsedBuy,
        );
        await context.reply(formatCryptoTradeMessage(trade));
        return;
      }

      const sellAll =
        amountArgs.length === 1 && (firstArgLower === "all" || firstArgLower === "semua");
      const sellUnitsMicro = sellAll ? null : parseDecimalToMicroUnits(amountArgs[0] ?? "");
      if (!sellAll && (amountArgs.length > 1 || sellUnitsMicro === null)) {
        await context.reply(USAGE_BUY_SELL);
        return;
      }

      const trade = await cryptoMarketService.sellCrypto(
        context.chatJid,
        senderJid,
        symbol,
        sellAll ? "all" : (sellUnitsMicro ?? 0n),
      );
      await context.reply(formatCryptoTradeMessage(trade));
    } catch (error: unknown) {
      await context.reply(formatUserSafeError(error, "Gagal memproses transaksi kripto."));
    }
    return;
  }

  await context.reply(
    "Gunakan `.crypto market`, `.crypto buy`, `.crypto sell`, atau `.crypto portofolio`.",
  );
}

export const cryptoCommand: CommandDefinition = {
  name: "crypto",
  aliases: ["kripto"],
  execute: handleCrypto,
};
