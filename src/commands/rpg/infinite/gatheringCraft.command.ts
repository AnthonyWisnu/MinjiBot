import { rpgInfiniteService } from "../../../services/rpg/rpgInfinite.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatCompactRupiah, formatRupiah } from "../../../utils/currency";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveRpgGroup, formatItemList, resolveRpgSender, tagOf } from "./rpgInfiniteContext";

async function handleHeal(context: CommandContext): Promise<void> {
  if (!(await ensureActiveRpgGroup(context))) return;
  const rawCount = context.args[0];
  const count = rawCount ? Number.parseInt(rawCount, 10) : undefined;
  if (rawCount && (count === undefined || !Number.isInteger(count) || count <= 0)) {
    await context.reply("Format salah. Gunakan: .heal [jumlah potion]\nContoh: .heal atau .heal 2");
    return;
  }
  try {
    const sender = await resolveRpgSender(context);
    const res = await rpgInfiniteService.healPlayer(context.chatJid, sender, count);
    await context.reply(
      [
        "*[ PULIHKAN HP ]*",
        `Potion dipakai: ${String(res.potionsUsed)}`,
        `HP Sekarang: ${String(res.hpBefore)} -> *${String(res.hpAfter)}/100*`,
        `Sisa Potion: ${String(res.potionsLeft)}`,
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memulihkan HP."));
  }
}

async function handleAdventure(context: CommandContext): Promise<void> {
  if (!(await ensureActiveRpgGroup(context))) return;
  try {
    const sender = await resolveRpgSender(context);
    const res = await rpgInfiniteService.runAdventure(context.chatJid, sender);
    await context.reply(
      [
        "*[ PETUALANGAN RPG ]*",
        `${tagOf(sender)} menjelajahi *${res.zone}*!`,
        `Uang: +${formatRupiah(res.moneyGained)} | XP: +${String(res.xpGained)} XP`,
        `Item: ${formatItemList(res.itemsFound)}`,
        `Peti: ${res.crateFound ? `1x ${res.crateFound} crate` : "-"}`,
        `HP: -${String(res.hpLost)} (Sisa ${String(res.hpAfter)}/100)`,
        ...(res.enchantNote ? [`Enchant: ${res.enchantNote}`] : []),
        `Dompet: ${formatRupiah(res.currentMoney)}`,
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menjalankan petualangan."));
  }
}

async function handleGather(context: CommandContext, action: "nebang" | "berkebon"): Promise<void> {
  if (!(await ensureActiveRpgGroup(context))) return;
  try {
    const sender = await resolveRpgSender(context);
    const res = await rpgInfiniteService.runGathering(context.chatJid, sender, action);
    const title = action === "nebang" ? "NEBANG KAYU" : "BERKEBON BUAH";
    const toolName = res.toolLabel ?? (action === "nebang" ? "Pickaxe" : "Pancingan");
    const bonusText =
      res.toolBonusPercent > 0 ? ` (Bonus ${toolName} Lv.${String(res.toolLevel ?? 0)} +${String(res.toolBonusPercent)}%)` : "";
    await context.reply(
      [
        `*[ ${title} ]*`,
        `Pelaku: ${tagOf(sender)}`,
        `Uang: +${formatRupiah(res.moneyGained)}${bonusText} | XP: +${String(res.xpGained)} XP`,
        `Hasil: ${formatItemList(res.itemsGained)}`,
        ...(res.enchantNote ? [`Enchant: ${res.enchantNote}`] : []),
        `Dompet: ${formatRupiah(res.currentMoney)}`,
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, `Gagal menjalankan .${action}.`));
  }
}

async function handleCook(context: CommandContext): Promise<void> {
  if (!(await ensureActiveRpgGroup(context))) return;
  const recipeArg = context.args[0]?.trim().toLowerCase();
  if (!recipeArg || recipeArg === "list") {
    const recipes = rpgInfiniteService.listCookRecipes();
    const lines = recipes.map((r, idx) => {
      const ings = Object.entries(r.ingredients).map(([k, v]) => `${String(v)} ${k}`).join(" + ");
      return `*${String(idx + 1)}. ${r.label}* (${r.id})\n  Bahan: ${ings} | Jual: ${formatCompactRupiah(r.sellPrice)} | Buff: ${r.buffDesc}`;
    });
    await context.reply(
      [
        "*[ DAPUR RESEP MASAK ]*",
        ...lines,
        "",
        "Perintah: .masak <resep> [jml] | .makan <resep> | .shop sell <resep> all",
      ].join("\n"),
    );
    return;
  }

  const qtyArg = context.args[1];
  const qty = qtyArg ? Number.parseInt(qtyArg, 10) : 1;
  if (!Number.isInteger(qty) || qty <= 0) {
    await context.reply("Jumlah masakan harus bilangan bulat positif.");
    return;
  }
  try {
    const sender = await resolveRpgSender(context);
    const res = await rpgInfiniteService.cookFood(context.chatJid, sender, recipeArg, qty);
    await context.reply(
      [
        "*[ MEMASAK BERHASIL ]*",
        `Masakan: ${String(res.quantity)}x *${res.recipeLabel}*`,
        `XP Didapat: +${String(res.xpGained)} XP`,
        `Total Stok: ${String(res.totalOwned)} (${formatRupiah(res.sellValueEach)}/porsi)`,
        `Tips: Santap lewat .makan ${res.recipeId} atau jual lewat .shop sell ${res.recipeId} all.`,
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memasak."));
  }
}

export const gatheringCraftCommands: CommandDefinition[] = [
  { name: "heal", execute: handleHeal },
  { name: "adventure", aliases: ["petualangan", "adv"], execute: handleAdventure },
  { name: "nebang", execute: (ctx) => handleGather(ctx, "nebang") },
  { name: "berkebon", aliases: ["berkebun"], execute: (ctx) => handleGather(ctx, "berkebon") },
  { name: "masak", aliases: ["cook"], execute: handleCook },
];
