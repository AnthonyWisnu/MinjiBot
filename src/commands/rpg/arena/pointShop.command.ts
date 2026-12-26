import { LIMIT_PRICE_POINTS } from "../../../services/member/limitPurchase.service";
import { POINT_SHOP_CRATE_PRICES } from "../../../services/rpg/arenaGiveawayShop.service";
import type { CommandDefinition } from "../../../types/command";

export const pointShopCommand: CommandDefinition = {
  name: "tokopoin",
  aliases: ["pointshop"],
  async execute(context) {
    if (!context.isGroup || !context.tenantGroup) {
      context.markFailed?.("rejected");
      await context.reply("Perintah ini hanya bisa digunakan di dalam grup aktif.");
      return;
    }
    await context.reply([
      "*[ TOKO POIN ]*",
      `Limit: *${LIMIT_PRICE_POINTS.toLocaleString("id-ID")} poin per limit* (.belilimit)`,
      `Peti Common: *${POINT_SHOP_CRATE_PRICES.common.toLocaleString("id-ID")} Poin*`,
      `Peti Uncommon: *${POINT_SHOP_CRATE_PRICES.uncommon.toLocaleString("id-ID")} Poin*`,
      `Peti Mythic: *${POINT_SHOP_CRATE_PRICES.mythic.toLocaleString("id-ID")} Poin*`,
      "",
      "Gunakan *.belikotak <tier> [jumlah]* untuk membeli peti.",
    ].join("\n"));
  },
};
