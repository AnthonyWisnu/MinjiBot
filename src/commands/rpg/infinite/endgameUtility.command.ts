import { identityResolverService } from "../../../services/identity/identityResolver.service";
import { COOK_RECIPES } from "../../../services/rpg/rpgCatalog";
import { rpgInfiniteService } from "../../../services/rpg/rpgInfinite.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatUserSafeError } from "../../../utils/userSafeError";

function tagOf(jid: string): string {
  return `@${jid.split("@")[0] ?? jid}`;
}

async function resolveSender(context: CommandContext): Promise<string> {
  return identityResolverService.resolveCanonicalUserJid(
    context.socket,
    context.chatJid,
    context.senderUserJid,
    context.senderAltJids,
  );
}

async function ensureActiveGroup(context: CommandContext): Promise<boolean> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah RPG ini hanya bisa digunakan di grup aktif.");
    return false;
  }
  return true;
}

async function handleChooseActivePet(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const rawPet = context.args[0]?.trim();
  if (!rawPet) {
    await context.reply(
      [
        "*[ PILIH PET AKTIF ]*",
        "Format: *.pilihpet <nama>*",
        "Pilihan: kucing, kyubi, centaur, griffin, naga, phonix",
        "Contoh: *.pilihpet naga*",
      ].join("\n"),
    );
    return;
  }

  try {
    const sender = await resolveSender(context);
    const res = await rpgInfiniteService.chooseActivePet(context.chatJid, sender, rawPet);
    await context.reply(
      [
        "*[ PET AKTIF DIPERBARUI ]*",
        `${tagOf(sender)} mengaktifkan *${res.petLabel}* (Lv.${String(res.level)})!`,
        `Kenyang: ${String(res.hunger)}%${res.hungerWeakened ? " (Peringatan: hunger < 20% melemahkan perk pet 50%, segera .feed!)" : ""}`,
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memilih pet aktif."));
  }
}

async function handleEatFood(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const rawFood = context.args[0]?.trim();
  if (!rawFood) {
    const list = COOK_RECIPES.map((r) => `- *${r.id}* (${r.label}): ${r.buffDesc}`).join("\n");
    await context.reply(
      [
        "*[ MAKAN HIDANGAN RPG ]*",
        "Format: *.makan <resep>*",
        list,
        "Contoh: *.makan steak*",
      ].join("\n"),
    );
    return;
  }

  try {
    const sender = await resolveSender(context);
    const res = await rpgInfiniteService.eatFood(context.chatJid, sender, rawFood);
    const effects = [
      res.atkPct > 0 ? `+${String(res.atkPct)}% ATK` : null,
      res.defPct > 0 ? `+${String(res.defPct)}% DEF` : null,
      res.xpPct > 0 ? `+${String(res.xpPct)}% XP` : null,
    ].filter(Boolean);
    await context.reply(
      [
        "*[ MAKAN BERHASIL ]*",
        `${tagOf(sender)} menyantap *${res.foodLabel}*!`,
        `HP Pulih: +${String(res.hpHealed)} (${String(res.hpBefore)} -> ${String(res.hpAfter)}/100)`,
        `Buff Aktif (${String(res.buffDurationMin)} menit): ${effects.join(", ")}`,
        `Sisa Stok: ${String(res.remainingOwned)}`,
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menyantap makanan."));
  }
}

export const endgameUtilityCommands: CommandDefinition[] = [
  { name: "pilihpet", aliases: ["setpet", "petaktif"], execute: handleChooseActivePet },
  { name: "makan", aliases: ["eat", "makanmakanan"], execute: handleEatFood },
];
