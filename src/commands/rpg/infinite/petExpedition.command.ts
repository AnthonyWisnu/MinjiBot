import { normalizePetType, PET_EXPEDITION_DURATION_MS } from "../../../services/rpg/rpgCatalog";
import { type PetExpeditionClaimResult, rpgInfiniteService } from "../../../services/rpg/rpgInfinite.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatRemainingDuration, formatRupiah } from "../../../utils/currency";
import { uiBoldField, uiField, uiHeader, uiQuickNav, uiSection, uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveRpgGroup, formatItemList, resolveRpgSender, tagOf } from "./rpgInfiniteContext";

function formatClaimedExpedition(res: PetExpeditionClaimResult): string {
  const lvNote =
    res.petNewLevel > res.petOldLevel
      ? `Lv.${String(res.petOldLevel)} -> *Lv.${String(res.petNewLevel)}* (Naik Level)`
      : `Lv.${String(res.petNewLevel)} (+${String(res.petExpGained)} EXP Pet)`;
  return [
    uiHeader("EKSPEDISI PET SELESAI"),
    uiField("Pet", `*${res.petLabel}* (${lvNote})`),
    uiField("Lokasi", res.zoneName),
    uiBoldField("Uang", `+${formatRupiah(res.moneyGained)}`),
    uiField("XP Kamu", `+${String(res.xpGained)} XP`),
    uiField("Bawaan", formatItemList(res.itemsFound)),
    uiField("Peti", res.crateFound ? `1x peti ${res.crateFound}` : "-"),
    uiBoldField("Dompet", formatRupiah(res.currentMoney)),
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
            uiHeader("EKSPEDISI PET AKTIF"),
            uiBoldField("Pet", `${st.active.petLabel} (Lv.${String(st.active.petLevel)})`),
            uiField("Lokasi", st.active.zoneName),
            uiBoldField("Sisa Waktu", formatRemainingDuration(st.active.remainingMs)),
            "Ambil hasil setelah selesai lewat *.ekspedisipet klaim*.",
          ].join("\n"),
        );
        return;
      }

      const petLines =
        st.ownedPets.length > 0
          ? st.ownedPets.map(
              (p, idx) =>
                `${String(idx + 1)}. *${p.label}* (${p.id}) · Lv.${String(p.level)} · Kenyang ${String(p.hunger)}%`,
            )
          : ["Belum punya pet. Adopsi di *.petshop* atau *.telurpet*."];
      await context.reply(
        [
          uiHeader("EKSPEDISI PET"),
          uiField("Durasi", formatRemainingDuration(PET_EXPEDITION_DURATION_MS)),
          uiField("Hadiah", "Pakan, Bahan, Ramuan, dan Peti"),
          "",
          uiSection("Pet Siap Berangkat"),
          ...petLines,
          uiQuickNav([".ekspedisipet <pet|mulai>", ".ekspedisipet klaim"]),
        ].join("\n"),
      );
      return;
    }

    const chosenPet = sub === "mulai" || sub === "start" || sub === "auto" ? undefined : normalizePetType(sub);
    if (sub !== "mulai" && sub !== "start" && sub !== "auto" && !chosenPet) {
      await context.reply(
        uiUsage("EKSPEDISI PET", ".ekspedisipet <pet|mulai|klaim>", [
          ".ekspedisipet naga",
          ".ekspedisipet klaim",
        ]),
      );
      return;
    }

    const res = await rpgInfiniteService.startPetExpedition(context.chatJid, sender, chosenPet ?? undefined);
    await context.reply(
      [
        uiHeader("EKSPEDISI PET DIMULAI"),
        `${tagOf(sender)} mengirim *${res.petLabel}* (Lv.${String(res.petLevel)}).`,
        uiBoldField("Tujuan", res.zoneName),
        uiField("Durasi", formatRemainingDuration(res.durationMs)),
        uiField("Sisa Kenyang", `${String(res.hungerAfter)}%`),
        `Ketik *.ekspedisipet klaim* setelah ${formatRemainingDuration(res.durationMs)}.`,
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
