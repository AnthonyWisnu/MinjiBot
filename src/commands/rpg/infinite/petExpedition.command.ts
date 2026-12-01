import { normalizePetType, PET_EXPEDITION_DURATION_MS } from "../../../services/rpg/rpgCatalog";
import { type PetExpeditionClaimResult, rpgInfiniteService } from "../../../services/rpg/rpgInfinite.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatRemainingDuration, formatRupiah } from "../../../utils/currency";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveRpgGroup, formatItemList, resolveRpgSender, tagOf } from "./rpgInfiniteContext";

function formatClaimedExpedition(res: PetExpeditionClaimResult): string {
  const lvNote =
    res.petNewLevel > res.petOldLevel
      ? `Lv.${String(res.petOldLevel)} -> *Lv.${String(res.petNewLevel)}* (NAIK LEVEL)`
      : `Lv.${String(res.petNewLevel)} (+${String(res.petExpGained)} EXP Pet)`;
  return [
    "*[ EKSPEDISI PET SELESAI ]*",
    `Pet: *${res.petLabel}* (${lvNote}) | Lokasi: ${res.zoneName}`,
    `Uang: +${formatRupiah(res.moneyGained)} | XP Kamu: +${String(res.xpGained)} XP`,
    `Bawaan: ${formatItemList(res.itemsFound)}`,
    `Peti: ${res.crateFound ? `1x ${res.crateFound} crate` : "-"}`,
    `Dompet: ${formatRupiah(res.currentMoney)}`,
  ].join("\n");
}

async function handleEkspedisiPet(context: CommandContext): Promise<void> {
  if (!(await ensureActiveRpgGroup(context))) return;
  const sub = (context.args[0] ?? "").trim().toLowerCase();

  try {
    const sender = await resolveRpgSender(context);

    if (sub === "klaim" || sub === "claim" || sub === "ambil" || sub === "selesai") {
      const res = await rpgInfiniteService.claimPetExpedition(context.chatJid, sender);
      await context.reply(formatClaimedExpedition(res), { mentions: [sender] });
      return;
    }

    if (!sub || sub === "status" || sub === "cek") {
      const st = await rpgInfiniteService.getPetExpeditionStatus(context.chatJid, sender);
      if (st.active) {
        if (st.active.ready) {
          const res = await rpgInfiniteService.claimPetExpedition(context.chatJid, sender);
          await context.reply(formatClaimedExpedition(res), { mentions: [sender] });
          return;
        }
        await context.reply(
          [
            "*[ EKSPEDISI PET AKTIF ]*",
            `Pet: *${st.active.petLabel}* (Lv.${String(st.active.petLevel)})`,
            `Lokasi: ${st.active.zoneName}`,
            `Sisa waktu: *${formatRemainingDuration(st.active.remainingMs)}*`,
            "Ambil hasil setelah selesai: .ekspedisipet klaim",
          ].join("\n"),
        );
        return;
      }

      const petLines =
        st.ownedPets.length > 0
          ? st.ownedPets.map(
              (p, idx) =>
                `${String(idx + 1)}. *${p.label}* (${p.id}) - Lv.${String(p.level)} | Kenyang ${String(p.hunger)}%`,
            )
          : ["Belum punya pet. Adopsi di .petshop atau .telurpet."];
      await context.reply(
        [
          "*[ EKSPEDISI PET ]*",
          `Durasi: ${formatRemainingDuration(PET_EXPEDITION_DURATION_MS)} | Loot: Pakan, Bahan, Ramuan, Peti`,
          "",
          "*Pet Siap Berangkat:*",
          ...petLines,
          "",
          "Perintah: .ekspedisipet <pet|mulai> | .ekspedisipet klaim",
        ].join("\n"),
      );
      return;
    }

    const chosenPet = sub === "mulai" || sub === "start" || sub === "auto" ? undefined : normalizePetType(sub);
    if (sub !== "mulai" && sub !== "start" && sub !== "auto" && !chosenPet) {
      await context.reply("Format: .ekspedisipet <kucing|kyubi|centaur|griffin|naga|phonix> atau .ekspedisipet klaim");
      return;
    }

    const res = await rpgInfiniteService.startPetExpedition(context.chatJid, sender, chosenPet ?? undefined);
    await context.reply(
      [
        "*[ EKSPEDISI PET DIMULAI ]*",
        `${tagOf(sender)} mengirim *${res.petLabel}* (Lv.${String(res.petLevel)})!`,
        `Tujuan: *${res.zoneName}* | Durasi: ${formatRemainingDuration(res.durationMs)}`,
        `Sisa Kenyang: ${String(res.hungerAfter)}%`,
        `Ketik .ekspedisipet klaim setelah ${formatRemainingDuration(res.durationMs)}.`,
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses ekspedisi pet."));
  }
}

export const petExpeditionCommands: CommandDefinition[] = [
  { name: "ekspedisipet", aliases: ["petekspedisi", "kirimpet"], execute: handleEkspedisiPet },
];
