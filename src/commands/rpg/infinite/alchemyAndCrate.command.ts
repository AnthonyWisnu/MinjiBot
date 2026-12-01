import { normalizeCrateType } from "../../../services/rpg/rpgCatalog";
import { rpgInfiniteService } from "../../../services/rpg/rpgInfinite.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatRupiah } from "../../../utils/currency";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveRpgGroup, formatItemList, resolveRpgSender, tagOf } from "./rpgInfiniteContext";

async function handlePakaiAlkemis(context: CommandContext): Promise<void> {
  if (!(await ensureActiveRpgGroup(context))) return;
  const rawItem = (context.args[0] ?? "").trim().toLowerCase();
  if (!rawItem || rawItem === "list" || rawItem === "info") {
    await context.reply(
      [
        "*[ GUNAKAN ITEM LAB ALKEMIS ]*",
        "- .pakai elixir : Pulihkan HP 100/100 & sembuh UGD seketika",
        "- .pakai kapsulpet <pet> [jml] : +3.000 EXP langsung ke Pet",
        "- .pakai jampasir <aksi> : Reset 1 cooldown aksi RPG (CD pakai 18 jam)",
        "- .enchant <alat> batu : Pakai Batu Tempa (peluang Tinggi + Pity ke-10 Divine)",
        "",
        "Racik item baru di Lab Alkemis lewat .racik.",
      ].join("\n"),
    );
    return;
  }

  const arg1 = context.args[1];
  const arg2 = context.args[2];
  let quantity = 1;
  let targetArg = arg1;
  if (arg2 && /^\d+$/.test(arg2)) quantity = Number.parseInt(arg2, 10);
  else if (arg1 && /^\d+$/.test(arg1) && arg2) {
    quantity = Number.parseInt(arg1, 10);
    targetArg = arg2;
  }

  try {
    const sender = await resolveRpgSender(context);
    const res = await rpgInfiniteService.useAlchemyItem(context.chatJid, sender, rawItem, targetArg, quantity);
    await context.reply(
      [
        "*[ ITEM ALKEMIS DIGUNAKAN ]*",
        `${tagOf(sender)} memakai ${String(res.quantityUsed)}x *${res.itemLabel}*!`,
        `Efek: ${res.summaryText}`,
        `Sisa Stok: ${String(res.remainingOwned)} pcs`,
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menggunakan item alkemis."));
  }
}

async function handleRacik(context: CommandContext): Promise<void> {
  if (!(await ensureActiveRpgGroup(context))) return;
  const sub = (context.args[0] ?? "").trim().toLowerCase();
  if (sub === "pakai" || sub === "use" || sub === "minum") {
    await handlePakaiAlkemis({ ...context, args: context.args.slice(1) });
    return;
  }

  if (!sub || sub === "list" || sub === "daftar" || sub === "menu") {
    const recipes = rpgInfiniteService.listAlchemyRecipes();
    const blocks = recipes.map((r, idx) => {
      const ings = Object.entries(r.ingredients).map(([k, v]) => `${String(v)} ${k}`).join(" + ");
      return `*${String(idx + 1)}. ${r.label}* (${r.id})\n  Bahan: ${ings}\n  Efek: ${r.effectDesc}`;
    });
    await context.reply(
      [
        "*[ LAB ALKEMIS (.RACIK) ]*",
        ...blocks,
        "",
        "Perintah: .racik <elixir|kapsulpet|batutempa|jampasir> [jml] | .pakai <item>",
      ].join("\n"),
    );
    return;
  }

  const qtyArg = context.args[1];
  const qty = qtyArg ? Number.parseInt(qtyArg, 10) : 1;
  if (!Number.isInteger(qty) || qty <= 0) {
    await context.reply("Jumlah racikan harus bilangan bulat positif (contoh: .racik elixir 2).");
    return;
  }

  try {
    const sender = await resolveRpgSender(context);
    const res = await rpgInfiniteService.craftAlchemyBatch(context.chatJid, sender, sub, qty);
    await context.reply(
      [
        "*[ RACIKAN ALKEMIS BERHASIL ]*",
        `${tagOf(sender)} selesai meracik di Lab Alkemis!`,
        `Hasil: ${String(res.quantity)}x *${res.recipeLabel}* (${res.recipeId})`,
        `Bahan Pakai: ${formatItemList(res.ingredientsUsed)} | Kegunaan: ${res.effectDesc}`,
        `XP Racik: +${String(res.xpGained)} XP | Total Stok: ${String(res.totalOwned)} pcs`,
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal meracik bahan alkemis."));
  }
}

async function handleOpenCrate(context: CommandContext): Promise<void> {
  if (!(await ensureActiveRpgGroup(context))) return;
  const crate = normalizeCrateType(context.args[0]);
  if (!crate) {
    await context.reply("Format salah. Gunakan: .open <common|uncommon|mythic|legendary> [jumlah]\nContoh: .open common 2");
    return;
  }

  const qtyArg = context.args[1];
  const qty = qtyArg ? Number.parseInt(qtyArg, 10) : 1;
  if (!Number.isInteger(qty) || qty <= 0) {
    await context.reply("Jumlah peti harus bilangan bulat positif.");
    return;
  }

  try {
    const sender = await resolveRpgSender(context);
    const res = await rpgInfiniteService.openCrate(context.chatJid, sender, crate, qty);
    const petLines = res.petsGained.map((p) =>
      p.unlocked
        ? `- PET BARU! *${p.petLabel}* (Lv.${String(p.newLevel)}) masuk kandang!`
        : `- PET BONUS! *${p.petLabel}* kini Lv.${String(p.newLevel)}!`,
    );
    await context.reply(
      [
        "*[ GACHA PETI BERHASIL ]*",
        `Dibuka: ${String(res.openedCount)}x *${res.crateLabel}*`,
        `Uang: +${formatRupiah(res.moneyGained)} | XP: +${String(res.xpGained)} XP`,
        `Item: ${formatItemList(res.itemsGained)}`,
        ...petLines,
        `Dompet: ${formatRupiah(res.currentMoney)}`,
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membuka peti gacha."));
  }
}

export const alchemyAndCrateCommands: CommandDefinition[] = [
  { name: "racik", aliases: ["alkemis", "alchemy", "racikbahan"], execute: handleRacik },
  { name: "pakai", aliases: ["usealkemis", "pakairacik"], execute: handlePakaiAlkemis },
  { name: "open", aliases: ["gacha", "bukapeti"], execute: handleOpenCrate },
];
