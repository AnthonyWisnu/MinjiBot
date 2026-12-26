import { rpgInfiniteService, type ShopSellAllScope } from "../../../services/rpg/rpgInfinite.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatRupiah } from "../../../utils/currency";
import { uiBoldField, uiField, uiHeader, uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveRpgGroup, resolveRpgSender } from "./rpgInfiniteContext";
import { formatShopBuyReceipt, formatShopCatalogMessage, formatShopSellAllReceipt } from "./shop.formatter";

function parseShopBuyArgs(
  args: readonly string[],
): { requests: { itemId: string; quantity: number }[] } | { error: string } {
  const tokens = args
    .slice(1)
    .join(" ")
    .trim()
    .split(/[\s,]+/)
    .flatMap((part) => (part.includes(":") ? part.split(":") : [part]))
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t.length > 0);
  if (tokens.length === 0) return { error: "empty" };

  const requests: { itemId: string; quantity: number }[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!token) continue;
    if (/^-?\d+$/.test(token)) {
      return { error: `Urutan argumen salah di "${token}". Format multi-item: .shop buy kayu 10 besi 5 emas 2` };
    }
    let quantity = 1;
    const nextToken = tokens[i + 1];
    if (nextToken !== undefined && /^-?\d+$/.test(nextToken)) {
      const parsed = Number.parseInt(nextToken, 10);
      if (!Number.isInteger(parsed) || parsed <= 0) return { error: "Jumlah beli harus angka bulat positif." };
      quantity = parsed;
      i += 1;
    }
    requests.push({ itemId: token, quantity });
  }
  return { requests };
}

function resolveSellAllScope(rawScope: string | undefined): ShopSellAllScope | null {
  const norm = (rawScope ?? "").trim().toLowerCase();
  if (!norm || norm === "food" || norm === "makanan" || norm === "hasil") return "food";
  if (norm === "bahan" || norm === "material") return "material";
  if (norm === "all" || norm === "semua") return "all";
  return null;
}

async function handleShop(context: CommandContext): Promise<void> {
  if (!(await ensureActiveRpgGroup(context))) return;
  const sub = (context.args[0] ?? "list").trim().toLowerCase();
  if (sub === "list" || sub === "daftar" || sub === "menu") {
    await context.reply(formatShopCatalogMessage(rpgInfiniteService.listShopItems()));
    return;
  }

  const itemArg = context.args[1];
  const qtyArg = context.args[2];
  try {
    const sender = await resolveRpgSender(context);
    if (sub === "buy" || sub === "beli") {
      const parsed = parseShopBuyArgs(context.args);
      if ("error" in parsed) {
        await context.reply(
          parsed.error === "empty"
            ? uiUsage("BELI DI TOKO", ".shop buy <item> [jml]", [
                ".shop buy kayu 10",
                ".shop buy kayu 10 besi 5",
              ])
            : parsed.error,
        );
        return;
      }
      const res = await rpgInfiniteService.shopBuyBatch(context.chatJid, sender, parsed.requests);
      await context.reply(formatShopBuyReceipt(res));
      return;
    }

    if (
      sub === "sellall" ||
      sub === "jualsemua" ||
      (sub === "sell" && itemArg && (itemArg.toLowerCase() === "all" || itemArg.toLowerCase() === "semua"))
    ) {
      const scope = resolveSellAllScope(sub === "sell" ? context.args[2] : context.args[1]);
      if (!scope) {
        await context.reply(
          uiUsage("JUAL MASSAL TOKO", ".shop sellall [bahan|all]", [
            ".shop sellall",
            ".shop sellall bahan",
          ]),
        );
        return;
      }
      const res = await rpgInfiniteService.shopSellAll(context.chatJid, sender, scope);
      await context.reply(formatShopSellAllReceipt(res, scope));
      return;
    }

    if (sub === "sell" || sub === "jual") {
      if (!itemArg) {
        await context.reply(
          uiUsage("JUAL DI TOKO", ".shop sell <item> [jumlah|all]", [
            ".shop sell steak all",
            ".shop sellall",
          ]),
        );
        return;
      }
      const qtyOrAll =
        !qtyArg || qtyArg.toLowerCase() === "1" ? 1 : qtyArg.toLowerCase() === "all" || qtyArg.toLowerCase() === "semua" ? "all" : Number.parseInt(qtyArg, 10);
      if (qtyOrAll !== "all" && (!Number.isInteger(qtyOrAll) || qtyOrAll <= 0)) {
        await context.reply("Jumlah jual harus angka bulat positif atau 'all'.");
        return;
      }
      const res = await rpgInfiniteService.shopSell(context.chatJid, sender, itemArg, qtyOrAll);
      await context.reply(
        [
          uiHeader("PENJUALAN BERHASIL"),
          uiBoldField("Item", `${String(res.quantity)}x ${res.itemLabel}`),
          uiBoldField("Hasil Jual", `+${formatRupiah(res.totalMoney)}`),
          uiField("Sisa Stok", String(res.remainingQty)),
          uiBoldField("Dompet", formatRupiah(res.currentMoney)),
        ].join("\n"),
      );
      return;
    }

    await context.reply("Format toko: *.shop list* · *.shop buy <item> [jml]* · *.shop sell <item> [jml|all]* · *.shop sellall [bahan|all]*");
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses transaksi toko."));
  }
}

export const shopCommands: CommandDefinition[] = [
  { name: "shop", aliases: ["toko"], execute: handleShop },
];
