import { socialEconomyService } from "../../../services/fun/socialEconomy.service";
import type { CommandContext } from "../../../types/command";
import { parsePositiveBigIntMoneyInput } from "../../../utils/currency";
import { uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  formatAuctionHelp,
  formatAuctionInfo,
  formatAuctionOpened,
  formatAuctionSold,
  formatNewBid,
} from "./auction.formatter";
import { ensureGroup, isAdminOrOwner, resolveSender } from "./socialEconomyContext";

function parseOpenArgs(args: string[]): { itemName: string; startPrice: bigint } | null {
  const rest = args.slice(1).join(" ").trim();
  let itemName = "";
  let priceStr = "";
  if (rest.includes("|")) {
    const [left, right] = rest.split("|");
    itemName = (left ?? "").trim();
    priceStr = (right ?? "").trim();
  } else {
    const parts = rest.split(/\s+/);
    priceStr = parts.pop() ?? "";
    itemName = parts.join(" ").trim();
  }
  const startPrice = parsePositiveBigIntMoneyInput(priceStr);
  if (!itemName || startPrice === null) {
    return null;
  }
  return { itemName, startPrice };
}

export async function handleLelang(context: CommandContext): Promise<void> {
  if (!(await ensureGroup(context))) return;
  try {
    const sub = (context.args[0] ?? "").trim().toLowerCase();
    const sender = await resolveSender(context);

    if (!sub || sub === "help") {
      await context.reply(formatAuctionHelp());
      return;
    }

    if (sub === "buka" || sub === "open") {
      const parsed = parseOpenArgs(context.args);
      if (!parsed) {
        await context.reply(
          uiUsage("BUKA LELANG", ".lelang buka <nama barang> | <harga awal>", [
            ".lelang buka Gelar VIP | 50rb",
            ".lelang buka Naga 50rb",
          ]),
        );
        return;
      }
      const session = await socialEconomyService.openAuctionPersisted(
        context.chatJid,
        sender,
        parsed.itemName,
        parsed.startPrice,
      );
      await context.reply(
        formatAuctionOpened(session.itemName, session.sellerJid, session.startPrice),
        { mentions: [session.sellerJid] },
      );
      return;
    }

    if (sub === "info" || sub === "status") {
      const session = await socialEconomyService.loadAuction(context.chatJid);
      if (!session) {
        await context.reply("Belum ada lelang aktif di grup ini.");
        return;
      }
      const { text, mentions } = formatAuctionInfo(session);
      await context.reply(text, { mentions });
      return;
    }

    if (sub === "tutup" || sub === "close" || sub === "selesai") {
      const admin = await isAdminOrOwner(context);
      const { session, settled } = await socialEconomyService.closeAuction(
        context.chatJid,
        sender,
        admin,
      );
      if (!settled || !session.highestBidderJid) {
        await context.reply(`Lelang *${session.itemName}* ditutup tanpa ada penawar.`);
        return;
      }
      await context.reply(
        formatAuctionSold(
          session.itemName,
          session.highestBidderJid,
          session.sellerJid,
          session.currentBid,
        ),
        { mentions: [session.highestBidderJid, session.sellerJid] },
      );
      return;
    }

    if (sub === "batal" || sub === "cancel") {
      const admin = await isAdminOrOwner(context);
      const session = await socialEconomyService.cancelAuctionPersisted(
        context.chatJid,
        sender,
        admin,
      );
      await context.reply(`Lelang *${session.itemName}* berhasil dibatalkan.`);
      return;
    }

    await context.reply("Sub-perintah tidak dikenal. Ketik *.lelang* untuk melihat panduan.");
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses lelang."));
  }
}

export async function handleBid(context: CommandContext): Promise<void> {
  if (!(await ensureGroup(context))) return;
  try {
    const amount = parsePositiveBigIntMoneyInput(context.args[0] ?? "");
    if (amount === null) {
      await context.reply(uiUsage("TAWAR LELANG", ".bid <nominal>", [".bid 100rb"]));
      return;
    }

    const sender = await resolveSender(context);
    const session = await socialEconomyService.placeBid(context.chatJid, sender, amount);
    await context.reply(formatNewBid(session.itemName, sender, session.currentBid), {
      mentions: [sender],
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengajukan tawaran lelang."));
  }
}
