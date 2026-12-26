import { normalizePetType } from "../../../services/rpg/rpgCatalog";
import { rpgInfiniteService } from "../../../services/rpg/rpgInfinite.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatRupiah } from "../../../utils/currency";
import { uiBoldField, uiField, uiHeader } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { formatInventoryMessage, formatKandangMessage, formatPetShopCatalogMessage } from "./inventoryPetView.formatter";
import { ensureActiveRpgGroup, resolveRpgSender, tagOf } from "./rpgInfiniteContext";

async function handleInventory(context: CommandContext): Promise<void> {
  if (!(await ensureActiveRpgGroup(context))) return;
  try {
    const sender = await resolveRpgSender(context);
    const inv = await rpgInfiniteService.getInventory(context.chatJid, sender);
    await context.reply(formatInventoryMessage(sender, inv), { mentions: [sender] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membuka tas RPG."));
  }
}

async function handleKandang(context: CommandContext): Promise<void> {
  if (!(await ensureActiveRpgGroup(context))) return;
  try {
    const sender = await resolveRpgSender(context);
    const pen = await rpgInfiniteService.getPetPen(context.chatJid, sender);
    await context.reply(formatKandangMessage(sender, pen), { mentions: [sender] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal melihat kandang pet."));
  }
}

async function handlePetShop(context: CommandContext): Promise<void> {
  if (!(await ensureActiveRpgGroup(context))) return;
  const arg0 = (context.args[0] ?? "").trim().toLowerCase();
  const arg1 = (context.args[1] ?? "").trim().toLowerCase();
  if (!arg0 || arg0 === "list" || arg0 === "daftar" || arg0 === "katalog") {
    await context.reply(formatPetShopCatalogMessage());
    return;
  }

  const pet = normalizePetType(arg0 === "beli" || arg0 === "buy" || arg0 === "adopsi" ? arg1 : arg0);
  if (!pet) {
    await context.reply("Pet tidak dikenal. Gunakan .petshop untuk melihat daftar, atau .petshop beli kucing.");
    return;
  }

  try {
    const sender = await resolveRpgSender(context);
    const res = await rpgInfiniteService.adoptPet(context.chatJid, sender, pet);
    await context.reply(
      [
        uiHeader("ADOPSI PET BERHASIL"),
        uiField("Pemilik", tagOf(sender)),
        uiField("Pet Baru", `*${res.petLabel}* (Lv.1 · Kenyang 100%)`),
        uiField("Biaya", `-${formatRupiah(res.pricePaid)}`),
        uiField("Bonus XP", `+${String(res.xpGained)} XP`),
        uiBoldField("Dompet", formatRupiah(res.currentMoney)),
        `Tips: Rawat lewat *.feed ${res.pet}*, aktifkan dengan *.pilihpet ${res.pet}*.`,
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengadopsi pet."));
  }
}

export const inventoryPetViewCommands: CommandDefinition[] = [
  { name: "inventory", aliases: ["inv", "tas"], execute: handleInventory },
  { name: "kandang", aliases: ["pet", "pets"], execute: handleKandang },
  { name: "petshop", aliases: ["tokopet", "adopsipet"], execute: handlePetShop },
];
