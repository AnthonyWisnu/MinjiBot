import { LIMIT_PRICE_POINTS } from "../../../services/member/limitPurchase.service";
import { POINT_SHOP_CRATE_PRICES } from "../../../services/rpg/arenaGiveawayShop.service";
import type { CommandDefinition } from "../../../types/command";
import { uiBoldField, uiBullet, uiHeader } from "../../../utils/mobileUi";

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
      uiHeader("TOKO POIN"),
      uiBullet(`Limit: *${LIMIT_PRICE_POINTS.toLocaleString("id-ID")} poin per limit* (*.belilimit*)`),
      uiBullet(uiBoldField("Peti Common", `${POINT_SHOP_CRATE_PRICES.common.toLocaleString("id-ID")} Poin`)),
      uiBullet(uiBoldField("Peti Uncommon", `${POINT_SHOP_CRATE_PRICES.uncommon.toLocaleString("id-ID")} Poin`)),
      uiBullet(uiBoldField("Peti Mythic", `${POINT_SHOP_CRATE_PRICES.mythic.toLocaleString("id-ID")} Poin`)),
      "",
      "Gunakan *.belikotak <tier> [jumlah]* untuk membeli peti.",
    ].join("\n"));
  },
};
