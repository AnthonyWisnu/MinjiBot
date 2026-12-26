import {
  arenaGiveawayShopService,
  POINT_SHOP_CRATE_PRICES,
  type PointShopCrateKey,
} from "../../../services/rpg/arenaGiveawayShop.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { uiBoldField, uiField, uiHeader, uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveGroup, resolveSender, tagOf } from "./arenaContext";

async function handleBeliKotak(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const rawArg = (context.args[0] ?? "").trim().toLowerCase();
  if (!rawArg) {
    context.markFailed?.("rejected");
    await context.reply(
      uiUsage(
        "BELI PETI POIN",
        ".belikotak <common|uncommon|mythic> [jumlah]",
        [".belikotak common 2", ".belikotak 220"],
        `Harga: Common ${String(POINT_SHOP_CRATE_PRICES.common)} Poin · Uncommon ${String(POINT_SHOP_CRATE_PRICES.uncommon)} Poin · Mythic ${String(POINT_SHOP_CRATE_PRICES.mythic)} Poin.`,
      ),
    );
    return;
  }

  let crate: PointShopCrateKey | null = null;
  let qty = context.args[1] ? Number.parseInt(context.args[1], 10) : 1;

  if (rawArg === "common" || rawArg === "uncommon" || rawArg === "mythic") {
    crate = rawArg;
  } else if (/^\d+$/.test(rawArg)) {
    const budget = Number.parseInt(rawArg, 10);
    if (budget >= POINT_SHOP_CRATE_PRICES.mythic) {
      crate = "mythic";
      qty = Math.min(10, Math.floor(budget / POINT_SHOP_CRATE_PRICES.mythic));
    } else if (budget >= POINT_SHOP_CRATE_PRICES.uncommon) {
      crate = "uncommon";
      qty = Math.min(10, Math.floor(budget / POINT_SHOP_CRATE_PRICES.uncommon));
    } else if (budget >= POINT_SHOP_CRATE_PRICES.common) {
      crate = "common";
      qty = Math.min(10, Math.floor(budget / POINT_SHOP_CRATE_PRICES.common));
    } else {
      context.markFailed?.("rejected");
      await context.reply(
        `Minimal ${String(POINT_SHOP_CRATE_PRICES.common)} Poin untuk membeli peti Common. Lihat *.tokopoin*.`,
      );
      return;
    }
  }

  if (!crate) {
    context.markFailed?.("rejected");
    await context.reply("Pilih peti: *common*, *uncommon*, atau *mythic*. Contoh: *.belikotak uncommon 1*");
    return;
  }

  try {
    const sender = await resolveSender(context);
    const res = await arenaGiveawayShopService.buyCrateWithPoints(
      context.chatJid,
      sender,
      crate,
      qty,
    );
    await context.reply(
      [
        uiHeader("BELI PETI DENGAN POIN"),
        uiField("Pembeli", tagOf(sender)),
        uiBoldField("Item", `${String(res.quantity)}x ${res.crate.toUpperCase()} CRATE`),
        uiBoldField("Biaya", `-${res.pointsSpent.toLocaleString("id-ID")} Poin`),
        uiBoldField("Sisa Poin", `${res.currentPoints.toLocaleString("id-ID")} Poin`),
        uiField("Stok Peti", `*${String(res.ownedCrates)}x* (Buka: *.open ${res.crate}*)`),
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    context.markFailed?.("error");
    await context.reply(formatUserSafeError(error, "Gagal membeli peti dengan poin."));
  }
}

export const crateShopCommands: CommandDefinition[] = [
  { name: "belikotak", aliases: ["belicrate"], execute: handleBeliKotak },
];
