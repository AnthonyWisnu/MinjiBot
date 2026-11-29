import { identityResolverService } from "../../services/identity/identityResolver.service";
import {
  normalizeBossFightId,
  normalizeCrateType,
  normalizePetEggTier,
  normalizePetType,
  normalizeToolType,
  PET_EGG_CATALOG,
  PET_EXPEDITION_DURATION_MS,
  PET_SHOP_CATALOG,
  SHOP_ITEM_MAP,
  TOOL_SPECS,
} from "../../services/rpg/rpgCatalog";
import {
  BUSINESS_CAPITAL_PER_PERSON,
  rpgGroupInteractionService,
} from "../../services/rpg/rpgGroupInteraction.service";
import {
  ENCHANT_MIN_TOOL_LEVEL,
  MAX_DAILY_SHOP_CRATE_BUY,
  MAX_PET_LEVEL,
  MAX_PET_STAGE,
  MAX_TOOL_LEVEL,
  rpgInfiniteService,
} from "../../services/rpg/rpgInfinite.service";
import type { BossFightId, PetType, ToolType } from "../../services/rpg/rpgState";
import type { CommandContext, CommandDefinition } from "../../types/command";
import {
  absBigInt,
  formatCompactRupiah,
  formatRemainingDuration,
  formatRupiah,
} from "../../utils/currency";
import { sendEventBannerOrReply } from "../../utils/eventBannerSender";
import { getBotCanonicalJids, normalizeUserJid } from "../../utils/jid";
import { formatUserSafeError } from "../../utils/userSafeError";

async function ensureActiveGroup(context: CommandContext): Promise<boolean> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah RPG ini hanya bisa digunakan di grup aktif.");
    return false;
  }
  return true;
}

async function resolveSender(context: CommandContext): Promise<string> {
  return identityResolverService.resolveCanonicalUserJid(
    context.socket,
    context.chatJid,
    context.senderUserJid,
    context.senderAltJids,
  );
}

function tagOf(jid: string): string {
  return `@${jid.split("@")[0] ?? jid}`;
}

function formatItemList(items: Record<string, number>): string {
  const entries = Object.entries(items).filter(([, qty]) => qty > 0);
  if (entries.length === 0) return "-";
  return entries
    .map(([id, qty]) => {
      const label = SHOP_ITEM_MAP.get(id)?.label ?? id;
      return `${label} x${String(qty)}`;
    })
    .join(", ");
}

async function handleInventory(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const inv = await rpgInfiniteService.getInventory(context.chatJid, sender);
    const ugdStatus =
      inv.ugdRemainingMs > 0
        ? `UGD (${formatRemainingDuration(inv.ugdRemainingMs)})`
        : "Sehat";

    const toolLines = inv.tools.map((t, idx) => {
      const branch = idx === inv.tools.length - 1 ? "└" : "├";
      const enchantSuffix = t.enchantTag ? ` ${t.enchantTag}` : "";
      return t.level > 0
        ? `  ${branch} *${t.label}* (\`${t.id}\`) : Lv.${String(t.level)} (Dur ${String(t.durability)}%)${enchantSuffix}`
        : `  ${branch} ${t.label} (\`${t.id}\`) : _Belum punya_`;
    });

    const ownedCrates = inv.crates.filter((c) => c.count > 0);
    const crateLines = ownedCrates.map((c, idx) => {
      const branch = idx === ownedCrates.length - 1 ? "└" : "├";
      return `  ${branch} \`${c.id}\` : *${String(c.count)} peti*`;
    });

    const itemLines = inv.items.map((item, idx) => {
      const branch = idx === inv.items.length - 1 ? "└" : "├";
      const estValue = item.sellPrice * BigInt(item.count);
      const valTag = estValue > 0n ? ` (~${formatCompactRupiah(estValue)})` : "";
      return `  ${branch} *${item.label}* (\`${item.id}\`) : x${String(item.count)}${valTag}`;
    });

    await context.reply(
      [
        "╭─〔 TAS & STATUS RPG 〕─╮",
        `│ Pemilik : ${tagOf(sender)}`,
        `│ Level   : Lv.${String(inv.level)} | HP ${String(inv.hp)}/${String(inv.maxHp)}`,
        `│ Dompet  : *${formatCompactRupiah(inv.moneyBalance)}*`,
        `│ Status  : ${ugdStatus}`,
        "╰───────────────────────╯",
        "",
        "*Peralatan:*",
        ...toolLines,
        "",
        "*Peti Gacha:*",
        ...(crateLines.length > 0 ? crateLines : ["  _Belum ada peti._"]),
        "",
        "*Isi Tas:*",
        ...(itemLines.length > 0
          ? itemLines
          : ["  _Tas masih kosong. Coba `.adventure` atau `.nebang`!_"]),
        "",
        "*Perintah Cepat:*",
        "• `.craft <alat>` | `.upgrade <alat>` | `.enchant <alat>`",
        "• `.open <peti>` | `.shop sell <kode> all`",
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membuka tas RPG."));
  }
}

async function handleKandang(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const pen = await rpgInfiniteService.getPetPen(context.chatJid, sender);
    const ownedPets = pen.pets.filter((p) => p.level > 0);
    const lockedPets = pen.pets.filter((p) => p.level <= 0);

    const ownedLines =
      ownedPets.length > 0
        ? ownedPets.map((p, idx) => {
            const isExp = pen.expedition?.pet === p.id;
            const expStatus = isExp && pen.expedition
              ? pen.expedition.ready
                ? "*SIAP KLAIM!* (`.ekspedisipet klaim`)"
                : `${pen.expedition.zoneName} (${formatRemainingDuration(pen.expedition.remainingMs)})`
              : null;
            const evoTag = p.stage > 0 ? `Stage ${String(p.stage)}/${String(MAX_PET_STAGE)}` : "Base";
            const expProgress =
              p.level >= MAX_PET_LEVEL ? "MAX" : `${String(p.exp)}/${String(p.neededExp)}`;
            const evoLine = p.readyToEvolve
              ? `✨ SIAP EVOLUSI -> *${p.nextEvoName ?? ""}* (\`.evolusi ${p.id}\`)`
              : p.nextEvoName && p.nextEvoMinLevel
                ? `Evo berikut: *${p.nextEvoName}* (Lv.${String(p.nextEvoMinLevel)})`
                : `Evolusi Maksimal (Stage ${String(MAX_PET_STAGE)})`;

            const subLines = [
              `  ├ Power : *${String(p.power)}* | ${evoTag} | EXP ${expProgress} | Kenyang ${String(p.hunger)}%`,
              `  ├ Perk  : ${p.perkTitle} (${p.perkSummary})`,
              ...(expStatus ? [`  ├ Eksp  : ${expStatus}`] : []),
              `  └ Evo   : ${evoLine}`,
            ];
            return [
              `*${String(idx + 1)}. ${p.label}* (\`${p.id}\`) — *Lv.${String(p.level)}/${String(MAX_PET_LEVEL)}*`,
              ...subLines,
            ].join("\n");
          })
        : ["  _Belum punya pet. Adopsi di `.petshop` atau `.telurpet`!_"];

    const lockedBlock =
      lockedPets.length > 0
        ? [
            "",
            "*Belum Dimiliki:*",
            `  ${lockedPets.map((p) => `\`${p.id}\``).join(", ")}`,
          ]
        : [];

    const expBoxLine = pen.expedition
      ? pen.expedition.ready
        ? `*${pen.expedition.petLabel}* siap klaim!`
        : `${pen.expedition.petLabel} (${formatRemainingDuration(pen.expedition.remainingMs)})`
      : "Siap kirim";

    const syn = pen.corruptionSynergy;
    const synLine =
      syn.ownedCount > 0
        ? `│ Sindikat  : ${String(syn.ownedCount)}/6 Pet (+${String(Math.round(syn.successRateBonus * 100))}% Anti-OTT · ${String(Math.round(syn.bonusTriggerChance * 100))}% Bonus)`
        : "│ Sindikat  : 0/6 Pet (Koleksi pet naikkan bonus .korupsi)";

    await context.reply(
      [
        "╭─〔 KANDANG PET 〕─╮",
        `│ Pemilik   : ${tagOf(sender)}`,
        `│ Pet Aktif : ${String(ownedPets.length)}/${String(pen.pets.length)}`,
        synLine,
        `│ Pakan     : ${String(pen.foodCount)} | Ramuan: ${String(pen.elixirCount)}`,
        `│ Ekspedisi : ${expBoxLine}`,
        "╰──────────────────╯",
        "",
        "*Koleksi Pet:*",
        ...ownedLines,
        ...lockedBlock,
        "",
        "*Perintah Cepat:*",
        "• `.feed <pet> [qty|all]` | `.ramuan <pet> [qty|all]`",
        "• `.evolusi [pet]` | `.ekspedisipet <pet>` | `.petshop` | `.telurpet`",
        "• Semua pet yang dimiliki ikut bekerja bersama di `.korupsi`/`.megakorupsi`!",
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal melihat kandang pet."));
  }
}

async function handlePetShop(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const arg0 = (context.args[0] ?? "").trim().toLowerCase();
  const arg1 = (context.args[1] ?? "").trim().toLowerCase();

  if (!arg0 || arg0 === "list" || arg0 === "daftar" || arg0 === "katalog") {
    const shopLines = PET_SHOP_CATALOG.map((p, idx) =>
      [
        `*${String(idx + 1)}. ${p.label}* (\`${p.id}\`)`,
        `  ├ Harga : *${formatCompactRupiah(p.price)}* (Min Lv.${String(p.minLevel)})`,
        `  └ Info  : ${p.desc}`,
      ].join("\n"),
    );
    const eggLines = PET_EGG_CATALOG.map(
      (e) =>
        `• *${e.label}* (\`${e.id}\`)\n  └ *${formatCompactRupiah(e.price)}* | Min Lv.${String(e.minLevel)} (100% menetas)`,
    );

    await context.reply(
      [
        "╭─〔 PET SHOP & TELUR PET 〕─╮",
        "│ Adopsi pet & tingkatkan Combat Power!",
        "╰───────────────────────────╯",
        "",
        "*Adopsi Langsung:*",
        ...shopLines,
        "",
        "*Gacha Telur Pet:*",
        ...eggLines,
        "",
        "*Perintah Cepat:*",
        "• `.petshop beli <pet>`",
        "• `.telurpet <biasa|langka|mitos>`",
        "_Pet mitos (Griffin/Naga/Phonix): .telurpet mitos, .open, atau .fight!_",
      ].join("\n"),
    );
    return;
  }

  const rawPet = arg0 === "beli" || arg0 === "buy" || arg0 === "adopsi" ? arg1 : arg0;
  const pet = normalizePetType(rawPet);
  if (!pet) {
    await context.reply(
      "Pet tidak dikenal. Gunakan *.petshop* untuk melihat daftar, atau *.petshop beli kucing*.",
    );
    return;
  }

  try {
    const sender = await resolveSender(context);
    const res = await rpgInfiniteService.adoptPet(context.chatJid, sender, pet);
    await context.reply(
      [
        "*── [ ADOPSI PET BERHASIL! ] ──*",
        `Pemilik   : ${tagOf(sender)}`,
        `Pet Baru  : *${res.petLabel}* (Lv.1 | Kenyang 100%)`,
        `Biaya     : -${formatRupiah(res.pricePaid)}`,
        `Bonus XP  : +${String(res.xpGained)} XP`,
        `Dompetmu  : ${formatRupiah(res.currentMoney)}`,
        "",
        `_Rawat dengan .feed ${res.pet}, kirim ekspedisi lewat .ekspedisipet ${res.pet}, dan cek .profile!_`,
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengadopsi pet."));
  }
}

async function handleTelurPet(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const rawTier = (context.args[0] ?? "").trim().toLowerCase();

  if (!rawTier || rawTier === "list" || rawTier === "info") {
    const lines = PET_EGG_CATALOG.map((e, idx) => {
      const poolText = e.pool.map((p) => `${p.pet} ${String(p.weight)}%`).join(", ");
      return [
        `*${String(idx + 1)}. ${e.label}* (\`${e.id}\`)`,
        `  ├ Harga : *${formatCompactRupiah(e.price)}* (Min Lv.${String(e.minLevel)})`,
        `  └ Peluang: ${poolText}`,
      ].join("\n");
    });
    await context.reply(
      [
        "╭─〔 PENETASAN TELUR PET 〕─╮",
        "│ 100% menetas! Duplikat = +1 Lv",
        `│ (Maks Lv.${String(MAX_PET_LEVEL)}, lebih = bonus item)`,
        "╰──────────────────────────╯",
        "",
        ...lines,
        "",
        "*Perintah Cepat:*",
        "• `.telurpet <biasa|langka|mitos>`",
        "• `.kandang` | `.petshop`",
      ].join("\n"),
    );
    return;
  }

  const tier = normalizePetEggTier(rawTier);
  if (!tier) {
    await context.reply("Tier telur tidak dikenal. Pilih: *biasa*, *langka*, atau *mitos*.");
    return;
  }

  try {
    const sender = await resolveSender(context);
    const res = await rpgInfiniteService.hatchPetEgg(context.chatJid, sender, tier);
    const outcomeLine =
      res.outcome === "unlocked"
        ? `PET BARU! *${res.petLabel}* (Lv.1) resmi masuk kandangmu!`
        : res.outcome === "leveled_up"
          ? `PET DUPLIKAT! *${res.petLabel}* naik level: Lv.${String(res.oldLevel)} -> *Lv.${String(res.newLevel)}*!`
          : `PET SUDAH MAX (Lv.${String(MAX_PET_LEVEL)})! Kompensasi: *${formatItemList(res.bonusItems)}*`;

    await context.reply(
      [
        "*── [ TELUR PET MENETAS! ] ──*",
        `Pemilik  : ${tagOf(sender)}`,
        `Telur    : *${res.eggLabel}* (-${formatRupiah(res.pricePaid)})`,
        `Hasil    : ${outcomeLine}`,
        `Bonus XP : +${String(res.xpGained)} XP`,
        `Dompetmu : ${formatRupiah(res.currentMoney)}`,
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menetaskan telur pet."));
  }
}

async function handleEkspedisiPet(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const sub = (context.args[0] ?? "").trim().toLowerCase();

  try {
    const sender = await resolveSender(context);

    if (sub === "klaim" || sub === "claim" || sub === "ambil" || sub === "selesai") {
      const res = await rpgInfiniteService.claimPetExpedition(context.chatJid, sender);
      const lvNote =
        res.petNewLevel > res.petOldLevel
          ? `Lv.${String(res.petOldLevel)} -> *Lv.${String(res.petNewLevel)}* (NAIK LEVEL!)`
          : `Lv.${String(res.petNewLevel)} (+${String(res.petExpGained)} EXP Pet)`;
      await context.reply(
        [
          "*── [ EKSPEDISI PET SELESAI! ] ──*",
          `Pet     : *${res.petLabel}* (${lvNote})`,
          `Lokasi  : ${res.zoneName}`,
          "",
          `• Uang     : +${formatRupiah(res.moneyGained)}`,
          `• XP Kamu  : +${String(res.xpGained)} XP`,
          `• Bawaan   : ${formatItemList(res.itemsFound)}`,
          `• Peti     : ${res.crateFound ? `1x ${res.crateFound} crate` : "-"}`,
          `• Dompetmu : ${formatRupiah(res.currentMoney)}`,
        ].join("\n"),
        { mentions: [sender] },
      );
      return;
    }

    if (!sub || sub === "status" || sub === "cek") {
      const st = await rpgInfiniteService.getPetExpeditionStatus(context.chatJid, sender);
      if (st.active) {
        if (st.active.ready) {
          const res = await rpgInfiniteService.claimPetExpedition(context.chatJid, sender);
          const lvNote =
            res.petNewLevel > res.petOldLevel
              ? `Lv.${String(res.petOldLevel)} -> *Lv.${String(res.petNewLevel)}* (NAIK LEVEL!)`
              : `Lv.${String(res.petNewLevel)} (+${String(res.petExpGained)} EXP Pet)`;
          await context.reply(
            [
              "*── [ EKSPEDISI PET SELESAI! ] ──*",
              `Pet     : *${res.petLabel}* (${lvNote})`,
              `Lokasi  : ${res.zoneName}`,
              "",
              `• Uang     : +${formatRupiah(res.moneyGained)}`,
              `• XP Kamu  : +${String(res.xpGained)} XP`,
              `• Bawaan   : ${formatItemList(res.itemsFound)}`,
              `• Peti     : ${res.crateFound ? `1x ${res.crateFound} crate` : "-"}`,
              `• Dompetmu : ${formatRupiah(res.currentMoney)}`,
            ].join("\n"),
            { mentions: [sender] },
          );
          return;
        }
        await context.reply(
          [
            "╭─〔 EKSPEDISI PET AKTIF 〕─╮",
            `│ Pet    : *${st.active.petLabel}* (Lv.${String(st.active.petLevel)})`,
            `│ Lokasi : ${st.active.zoneName}`,
            `│ Sisa   : *${formatRemainingDuration(st.active.remainingMs)}*`,
            "╰──────────────────────────╯",
            "",
            "*Ambil Hasil:* `.ekspedisipet klaim`",
          ].join("\n"),
        );
        return;
      }

      const petLines =
        st.ownedPets.length > 0
          ? st.ownedPets.map((p, idx) =>
              [
                `*${String(idx + 1)}. ${p.label}* (\`${p.id}\`)`,
                `  └ Lv.${String(p.level)} | Kenyang ${String(p.hunger)}%`,
              ].join("\n"),
            )
          : ["  _Belum punya pet. Adopsi di `.petshop` atau `.telurpet`!_"];

      await context.reply(
        [
          "╭─〔 EKSPEDISI PET 〕─╮",
          `│ Durasi : ${formatRemainingDuration(PET_EXPEDITION_DURATION_MS)}`,
          "│ Loot   : Pakan, Bahan, Ramuan, Peti",
          "╰────────────────────╯",
          "",
          "*Pet Siap Berangkat:*",
          ...petLines,
          "",
          "*Perintah Cepat:*",
          "• `.ekspedisipet <pet>` (atau `mulai`)",
          "• `.ekspedisipet klaim`",
        ].join("\n"),
      );
      return;
    }

    const chosenPet = sub === "mulai" || sub === "start" || sub === "auto" ? undefined : normalizePetType(sub);
    if (sub !== "mulai" && sub !== "start" && sub !== "auto" && !chosenPet) {
      await context.reply(
        "Format: *.ekspedisipet <kucing|kyubi|centaur|griffin|naga|phonix>* atau *.ekspedisipet klaim*",
      );
      return;
    }

    const res = await rpgInfiniteService.startPetExpedition(
      context.chatJid,
      sender,
      chosenPet ?? undefined,
    );
    await context.reply(
      [
        "*── [ EKSPEDISI PET DIMULAI! ] ──*",
        `${tagOf(sender)} mengirim *${res.petLabel}* (Lv.${String(res.petLevel)})!`,
        `• Tujuan       : *${res.zoneName}*`,
        `• Durasi       : ${formatRemainingDuration(res.durationMs)}`,
        `• Sisa Kenyang : ${String(res.hungerAfter)}%`,
        "",
        `Ketik *.ekspedisipet klaim* setelah ${formatRemainingDuration(res.durationMs)} untuk memanen hasil bawaannya!`,
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses ekspedisi pet."));
  }
}

async function handleHeal(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const rawCount = context.args[0];
  const count = rawCount ? Number.parseInt(rawCount, 10) : undefined;
  if (rawCount && (count === undefined || !Number.isInteger(count) || count <= 0)) {
    await context.reply("Format salah.\nGunakan: .heal [jumlah potion]\nContoh: .heal atau .heal 2");
    return;
  }

  try {
    const sender = await resolveSender(context);
    const res = await rpgInfiniteService.healPlayer(context.chatJid, sender, count);
    await context.reply(
      [
        "*── [ PULIHKAN HP ] ──*",
        `• Potion dipakai : ${String(res.potionsUsed)}`,
        `• HP Sekarang    : ${String(res.hpBefore)} -> *${String(res.hpAfter)}/100*`,
        `• Sisa Potion    : ${String(res.potionsLeft)}`,
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memulihkan HP."));
  }
}

async function handleAdventure(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const res = await rpgInfiniteService.runAdventure(context.chatJid, sender);
    await context.reply(
      [
        "*── [ PETUALANGAN RPG ] ──*",
        `${tagOf(sender)} menjelajahi *${res.zone}*!`,
        "",
        `• Uang     : +${formatRupiah(res.moneyGained)}`,
        `• XP       : +${String(res.xpGained)} XP`,
        `• Item     : ${formatItemList(res.itemsFound)}`,
        `• Peti     : ${res.crateFound ? `1x ${res.crateFound} crate` : "-"}`,
        `• HP       : -${String(res.hpLost)} (Sisa ${String(res.hpAfter)}/100)`,
        ...(res.enchantNote ? [`• Enchant  : ${res.enchantNote}`] : []),
        `• Dompetmu : ${formatRupiah(res.currentMoney)}`,
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menjalankan petualangan."));
  }
}

async function handleGather(context: CommandContext, action: "nebang" | "berkebon"): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const res = await rpgInfiniteService.runGathering(context.chatJid, sender, action);
    const title = action === "nebang" ? "NEBANG KAYU" : "BERKEBON BUAH";
    const toolName = res.toolLabel ?? (action === "nebang" ? "Pickaxe" : "Pancingan");
    const bonusText =
      res.toolBonusPercent > 0
        ? ` (Bonus ${toolName} Lv.${String(res.toolLevel ?? 0)} +${String(res.toolBonusPercent)}%)`
        : "";

    await context.reply(
      [
        `*── [ ${title} ] ──*`,
        `Pelaku : ${tagOf(sender)}`,
        "",
        `• Uang     : +${formatRupiah(res.moneyGained)}${bonusText}`,
        `• XP       : +${String(res.xpGained)} XP`,
        `• Hasil    : ${formatItemList(res.itemsGained)}`,
        ...(res.enchantNote ? [`• Enchant  : ${res.enchantNote}`] : []),
        `• Dompetmu : ${formatRupiah(res.currentMoney)}`,
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, `Gagal menjalankan .${action}.`));
  }
}

async function handleCook(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const recipeArg = context.args[0]?.trim().toLowerCase();
  if (!recipeArg || recipeArg === "list") {
    const recipes = rpgInfiniteService.listCookRecipes();
    const recipeLines = recipes.map((r, idx) => {
      const ings = Object.entries(r.ingredients)
        .map(([k, v]) => `${String(v)} ${k}`)
        .join(" + ");
      return [
        `*${String(idx + 1)}. ${r.label}* (\`${r.id}\`)`,
        `  ├ Bahan : ${ings}`,
        `  └ Jual  : *${formatCompactRupiah(r.sellPrice)}*/porsi`,
      ].join("\n");
    });
    await context.reply(
      [
        "╭─〔 DAPUR RESEP MASAK 〕─╮",
        "│ Olah bahan hasil buruan & panen",
        "│ jadi masakan bernilai jual tinggi!",
        "╰────────────────────────╯",
        "",
        ...recipeLines,
        "",
        "*Perintah Cepat:*",
        "• `.masak <resep> [jml]`",
        "• `.shop sell <resep> all`",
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
    const sender = await resolveSender(context);
    const res = await rpgInfiniteService.cookFood(context.chatJid, sender, recipeArg, qty);
    await context.reply(
      [
        "*── [ MEMASAK BERHASIL ] ──*",
        `• Masakan    : ${String(res.quantity)}x *${res.recipeLabel}*`,
        `• XP Didapat : +${String(res.xpGained)} XP`,
        `• Total Stok : ${String(res.totalOwned)} (${formatRupiah(res.sellValueEach)}/porsi)`,
        "",
        `_Jual di toko: .shop sell ${res.recipeId} all_`,
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memasak."));
  }
}

function parseShopBuyArgs(
  args: readonly string[],
): { requests: { itemId: string; quantity: number }[] } | { error: string } {
  const rawJoined = args.slice(1).join(" ").trim();
  const tokens = rawJoined
    .split(/[\s,]+/)
    .flatMap((part) => (part.includes(":") ? part.split(":") : [part]))
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t.length > 0);

  if (tokens.length === 0) {
    return { error: "empty" };
  }

  const requests: { itemId: string; quantity: number }[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!token) continue;
    if (/^-?\d+$/.test(token)) {
      return {
        error: `Urutan argumen salah di "${token}". Format multi-item: *.shop buy kayu 10 besi 5 emas 2*`,
      };
    }
    let quantity = 1;
    const nextToken = tokens[i + 1];
    if (nextToken !== undefined && /^-?\d+$/.test(nextToken)) {
      const parsed = Number.parseInt(nextToken, 10);
      if (!Number.isInteger(parsed) || parsed <= 0) {
        return { error: "Jumlah beli harus angka bulat positif." };
      }
      quantity = parsed;
      i += 1;
    }
    requests.push({ itemId: token, quantity });
  }
  return { requests };
}

function resolveSellAllScope(rawScope: string | undefined): "food" | "material" | "all" | null {
  const norm = (rawScope ?? "").trim().toLowerCase();
  if (!norm || norm === "food" || norm === "makanan" || norm === "hasil") {
    return "food";
  }
  if (norm === "bahan" || norm === "material") {
    return "material";
  }
  if (norm === "all" || norm === "semua") {
    return "all";
  }
  return null;
}

async function handleShop(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const sub = (context.args[0] ?? "list").trim().toLowerCase();

  if (sub === "list" || sub === "daftar" || sub === "menu") {
    const catalog = rpgInfiniteService.listShopItems();
    const supplies = catalog.filter((i) => i.category === "supply");
    const crates = catalog.filter((i) => i.category === "crate");
    const materials = catalog.filter((i) => i.category === "material");
    const sellOnly = catalog.filter((i) => i.buyPrice === null && i.category === "food");

    const fmtBuyable = (i: (typeof catalog)[number]) =>
      `• *${i.label}* (\`${i.id}\`)\n  └ Beli *${formatCompactRupiah(i.buyPrice ?? 0n)}* | Jual ${formatCompactRupiah(i.sellPrice)}`;

    await context.reply(
      [
        "╭─〔 TOKO RPG SULTAN 〕─╮",
        `│ Kuota Beli Peti: maks ${String(MAX_DAILY_SHOP_CRATE_BUY)}/hari WIB`,
        "╰──────────────────────╯",
        "",
        "*Kebutuhan & Pet:*",
        ...supplies.map(fmtBuyable),
        "",
        "*Peti Gacha (Item, XP & Peluang Pet):*",
        ...crates.map(fmtBuyable),
        "",
        "*Material Crafting:*",
        ...materials.map(fmtBuyable),
        "",
        "*Hasil Panen & Masak (Jual Saja):*",
        ...sellOnly.map((i) => `• \`${i.id}\` (${i.label}) : ${formatCompactRupiah(i.sellPrice)}`),
        "",
        "*Perintah Cepat:*",
        "• `.shop buy <kode> [jml]` | `.shop buy kayu 10 besi 5`",
        "• `.shop sell <kode> [jml|all]` | `.shop sellall [bahan|all]`",
      ].join("\n"),
    );
    return;
  }

  const itemArg = context.args[1];
  const qtyArg = context.args[2];

  try {
    const sender = await resolveSender(context);

    if (sub === "buy" || sub === "beli") {
      const parsed = parseShopBuyArgs(context.args);
      if ("error" in parsed) {
        if (parsed.error === "empty") {
          await context.reply(
            [
              "Format: *.shop buy <item> [jml]*",
              "Multi : *.shop buy kayu 10 besi 5 emas 2*",
            ].join("\n"),
          );
          return;
        }
        await context.reply(parsed.error);
        return;
      }

      const res = await rpgInfiniteService.shopBuyBatch(
        context.chatJid,
        sender,
        parsed.requests,
      );

      if (res.items.length === 1 && res.items[0]) {
        const single = res.items[0];
        await context.reply(
          [
            "*── [ PEMBELIAN BERHASIL ] ──*",
            `• Item       : ${String(single.quantity)}x ${single.itemLabel}`,
            `• Total Bayar: ${formatRupiah(res.totalMoney)}`,
            `• Stok Kamu  : ${String(single.remainingQty)}`,
            `• Sisa Dompet: ${formatRupiah(res.currentMoney)}`,
          ].join("\n"),
        );
        return;
      }

      const lines = res.items.map(
        (entry, idx) =>
          `  ${idx === res.items.length - 1 ? "└" : "├"} *${entry.itemLabel}* x${String(entry.quantity)} (${formatCompactRupiah(entry.subtotalMoney)}) — Stok: ${String(entry.remainingQty)}`,
      );
      await context.reply(
        [
          "*── [ PEMBELIAN TOKO MULTI-ITEM ] ──*",
          ...lines,
          `• Total Bayar : *-${formatRupiah(res.totalMoney)}*`,
          `• Sisa Dompet : ${formatRupiah(res.currentMoney)}`,
        ].join("\n"),
      );
      return;
    }

    if (
      sub === "sellall" ||
      sub === "jualsemua" ||
      (sub === "sell" && itemArg && (itemArg.toLowerCase() === "all" || itemArg.toLowerCase() === "semua"))
    ) {
      const scopeArg = sub === "sell" ? context.args[2] : context.args[1];
      const scope = resolveSellAllScope(scopeArg);
      if (!scope) {
        await context.reply(
          "Format: *.shop sellall [bahan|all]*\n• `.shop sellall` = jual buah/ikan/daging/masakan\n• `.shop sellall bahan` = jual kayu/batu/besi/emas/berlian\n• `.shop sellall all` = jual makanan + bahan (potion/peti tetap aman)",
        );
        return;
      }

      const res = await rpgInfiniteService.shopSellAll(context.chatJid, sender, scope);
      const itemLines = res.itemsSold.map(
        (entry, idx) =>
          `  ${idx === res.itemsSold.length - 1 ? "└" : "├"} ${entry.itemLabel} x${String(entry.quantity)} = *+${formatCompactRupiah(entry.subtotalMoney)}*`,
      );
      const safeNote =
        scope === "food"
          ? "\n_Info: Bahan crafting, potion, pakan/ramuan pet & peti tetap aman di tas. Pakai .shop sellall bahan untuk jual material._"
          : "\n_Info: Potion, pakan/ramuan pet, buff & peti tetap aman di tas._";

      await context.reply(
        [
          "*── [ JUAL MASSAL TOKO BERHASIL ] ──*",
          ...itemLines,
          `• Total Item  : ${String(res.totalQuantity)} unit`,
          `• Hasil Jual  : *+${formatRupiah(res.totalMoney)}*`,
          `• Dompetmu    : ${formatRupiah(res.currentMoney)}${safeNote}`,
        ].join("\n"),
      );
      return;
    }

    if (sub === "sell" || sub === "jual") {
      if (!itemArg) {
        await context.reply(
          "Format: .shop sell <item> [jumlah|all]\nMassal: *.shop sellall*\nContoh: .shop sell steak all",
        );
        return;
      }
      const qtyOrAll =
        !qtyArg || qtyArg.toLowerCase() === "1"
          ? 1
          : qtyArg.toLowerCase() === "all" || qtyArg.toLowerCase() === "semua"
            ? "all"
            : Number.parseInt(qtyArg, 10);
      if (qtyOrAll !== "all" && (!Number.isInteger(qtyOrAll) || qtyOrAll <= 0)) {
        await context.reply("Jumlah jual harus angka bulat positif atau 'all'.");
        return;
      }
      const res = await rpgInfiniteService.shopSell(context.chatJid, sender, itemArg, qtyOrAll);
      await context.reply(
        [
          "*── [ PENJUALAN BERHASIL ] ──*",
          `• Item       : ${String(res.quantity)}x ${res.itemLabel}`,
          `• Hasil Jual : +${formatRupiah(res.totalMoney)}`,
          `• Sisa Stok  : ${String(res.remainingQty)}`,
          `• Dompetmu   : ${formatRupiah(res.currentMoney)}`,
        ].join("\n"),
      );
      return;
    }

    await context.reply(
      "Format toko:\n• .shop list\n• .shop buy <item> [jml] (bisa multi-item: .shop buy kayu 10 besi 5)\n• .shop sell <item> [jml|all]\n• .shop sellall [bahan|all]",
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses transaksi toko."));
  }
}

function parseUpgradeStepToken(raw: string | undefined): number | "max" | null {
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "max" || normalized === "maks" || normalized === "all" || normalized === "semua") {
    return "max";
  }
  if (!/^\d+$/.test(normalized)) return null;
  const parsed = Number.parseInt(normalized, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

async function handleForge(context: CommandContext, mode: "craft" | "upgrade"): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const rawArg0 = (context.args[0] ?? "").trim().toLowerCase();
  const rawArg1 = (context.args[1] ?? "").trim().toLowerCase();

  const isCraftAll = mode === "craft" && (rawArg0 === "all" || rawArg0 === "semua");

  let tool = normalizeToolType(rawArg0);
  let upgradeSteps: number | "max" = 1;

  if (mode === "upgrade") {
    if (tool) {
      if (rawArg1) {
        const parsed = parseUpgradeStepToken(rawArg1);
        if (parsed === null) {
          await context.reply(
            "Jumlah upgrade harus angka positif atau 'max'. Contoh: *.upgrade sword 3* atau *.upgrade sword max*",
          );
          return;
        }
        upgradeSteps = parsed;
      }
    } else if (rawArg1) {
      const toolSecond = normalizeToolType(rawArg1);
      const parsedFirst = parseUpgradeStepToken(rawArg0);
      if (toolSecond && parsedFirst !== null) {
        tool = toolSecond;
        upgradeSteps = parsedFirst;
      }
    }
  }

  if (!isCraftAll && !tool) {
    const toolCards = Object.values(TOOL_SPECS).map((s, idx) => {
      const mats = Object.entries(mode === "craft" ? s.craftMaterials : s.upgradeMaterials)
        .map(([k, v]) => `${String(v)} ${k}`)
        .join(", ");
      const price = mode === "craft" ? s.craftCostMoney : s.upgradeMoneyPerLevel;
      const costText =
        mode === "upgrade"
          ? `*${formatCompactRupiah(price)}* x Lv`
          : `*${formatCompactRupiah(price)}*`;
      return [
        `*${String(idx + 1)}. ${s.label}* (\`${s.id}\`)`,
        `  ├ Bahan : ${mats}`,
        `  ├ Biaya : ${costText}`,
        `  └ Efek  : ${s.bonusDesc}`,
      ].join("\n");
    });

    await context.reply(
      [
        mode === "craft" ? "╭─〔 BENGKEL CRAFT ALAT 〕─╮" : "╭─〔 UPGRADE ALAT RPG 〕─╮",
        mode === "craft"
          ? "│ Buat alat baru dari material tas"
          : `│ Naikkan level alat (maks Lv.${String(MAX_TOOL_LEVEL)})`,
        mode === "craft" ? "╰─────────────────────────╯" : "╰───────────────────────╯",
        "",
        ...toolCards,
        "",
        "*Perintah Cepat:*",
        mode === "craft"
          ? "• `.craft <kode|all>` (contoh: `.craft sword` atau `.craft all`)"
          : `• \`.upgrade <kode> [jml|max]\` (Lv.${String(ENCHANT_MIN_TOOL_LEVEL)}+ bisa \`.enchant <alat>\`)`,
        "• `.tas` (cek bahan & level alat)",
      ].join("\n"),
    );
    return;
  }

  try {
    const sender = await resolveSender(context);
    if (mode === "craft") {
      const craftTarget: ToolType | "all" | null = isCraftAll ? "all" : tool;
      if (!craftTarget) {
        return;
      }
      const res = await rpgInfiniteService.craftToolsBatch(
        context.chatJid,
        sender,
        craftTarget,
      );
      if (res.crafted.length === 1 && res.crafted[0]) {
        const single = res.crafted[0];
        await context.reply(
          [
            "*── [ CRAFT BERHASIL ] ──*",
            `• Alat       : *${single.toolLabel}* -> Lv.${String(single.newLevel)}`,
            `• Durability : 100%`,
            `• Biaya      : ${formatRupiah(res.totalMoneySpent)}`,
            `• Bonus XP   : +${String(res.xpGained)} XP`,
            `• Sisa Dompet: ${formatRupiah(res.currentMoney)}`,
          ].join("\n"),
        );
        return;
      }

      const lines = res.crafted.map(
        (c, idx) =>
          `  ${idx === res.crafted.length - 1 ? "└" : "├"} *${c.toolLabel}* -> Lv.${String(c.newLevel)} (${formatCompactRupiah(c.moneySpent)})`,
      );
      await context.reply(
        [
          "*── [ CRAFT SEMUA ALAT BERHASIL ] ──*",
          ...lines,
          `• Total Biaya : -${formatRupiah(res.totalMoneySpent)}`,
          `• Bahan Pakai : ${formatItemList(res.materialsUsed)}`,
          `• Bonus XP    : +${String(res.xpGained)} XP`,
          `• Sisa Dompet : ${formatRupiah(res.currentMoney)}`,
        ].join("\n"),
      );
      return;
    }

    if (!tool) {
      return;
    }

    const res = await rpgInfiniteService.upgradeToolBatch(
      context.chatJid,
      sender,
      tool,
      upgradeSteps,
    );
    if (res.levelsGained === 1) {
      await context.reply(
        [
          "*── [ UPGRADE BERHASIL ] ──*",
          `• Alat       : *${res.toolLabel}* -> Lv.${String(res.newLevel)}`,
          `• Durability : ${String(res.durability)}%`,
          `• Biaya      : ${formatRupiah(res.totalMoneySpent)}`,
          `• Bonus XP   : +${String(res.xpGained)} XP`,
          `• Sisa Dompet: ${formatRupiah(res.currentMoney)}`,
        ].join("\n"),
      );
      return;
    }

    const stopNote =
      res.stoppedReason === "max_level"
        ? ` *(MAX Lv.${String(MAX_TOOL_LEVEL)}!)*`
        : res.stoppedReason === "insufficient_resources"
          ? " *(berhenti di batas uang/bahan)*"
          : "";
    await context.reply(
      [
        "*── [ BATCH UPGRADE ALAT ] ──*",
        `• Alat        : *${res.toolLabel}* Lv.${String(res.oldLevel)} -> *Lv.${String(res.newLevel)}* (+${String(res.levelsGained)} Lv)${stopNote}`,
        `• Durability  : ${String(res.durability)}%`,
        `• Total Biaya : -${formatRupiah(res.totalMoneySpent)}`,
        `• Bahan Pakai : ${formatItemList(res.materialsUsed)}`,
        `• Bonus XP    : +${String(res.xpGained)} XP`,
        `• Sisa Dompet : ${formatRupiah(res.currentMoney)}`,
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, `Gagal memproses .${mode}.`));
  }
}

async function handleRepair(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const rawArg = (context.args[0] ?? "").trim().toLowerCase();
  let target: ToolType | "all" = "all";
  if (rawArg && rawArg !== "all" && rawArg !== "semua") {
    const parsedTool = normalizeToolType(rawArg);
    if (!parsedTool) {
      await context.reply(
        "Format salah.\nGunakan: .repair [sword|armor|pickaxe|fishingrod|all]\nContoh: .repair all atau .repair sword",
      );
      return;
    }
    target = parsedTool;
  }

  try {
    const sender = await resolveSender(context);
    const res = await rpgInfiniteService.repairTools(context.chatJid, sender, target);
    const entryLines = res.repaired.map(
      (e) =>
        `• *${e.toolLabel}* Lv.${String(e.level)}: ${String(e.durabilityBefore)}% -> *${String(e.durabilityAfter)}%* (${formatRupiah(e.moneyCost)}, ${formatItemList(e.materialsUsed)})`,
    );

    await context.reply(
      [
        "*── [ BENGKEL PERBAIKAN ALAT ] ──*",
        ...entryLines,
        "",
        `• Total Biaya : -${formatRupiah(res.totalMoneyCost)}`,
        `• Total Bahan : ${formatItemList(res.totalMaterialsUsed)}`,
        `• Dompetmu    : ${formatRupiah(res.currentMoney)}`,
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memperbaiki alat."));
  }
}

async function handleEnchant(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const rawArg = (context.args[0] ?? "").trim().toLowerCase();

  try {
    const sender = await resolveSender(context);
    if (!rawArg || rawArg === "list" || rawArg === "info" || rawArg === "daftar") {
      const ov = await rpgInfiniteService.getEnchantOverview(context.chatJid, sender);
      const toolBlocks = ov.tools.map((t, idx) => {
        const statusLine =
          t.level <= 0
            ? "_Belum dimiliki_"
            : t.eligible
              ? `✅ Siap Tempa (Lv.${String(t.level)})`
              : `⚠️ Kurang Lv. (Lv.${String(t.level)}/${String(ov.minToolLevel)})`;
        const curLine = t.currentEnchantTag
          ? `  ├ Enchant : *${t.currentEnchantTag}* (${t.currentEnchantEffect ?? "-"})`
          : "  ├ Enchant : _Belum ada_";
        const poolText = t.availableEnchants.map((e) => e.name).join(" / ");
        return [
          `*${String(idx + 1)}. ${t.label}* (\`${t.id}\`) — ${statusLine}`,
          curLine,
          `  └ Pool    : ${poolText}`,
        ].join("\n");
      });

      await context.reply(
        [
          "╭─〔 TEMPA ENCHANT ALAT 〕─╮",
          `│ Syarat : Alat min *Lv.${String(ov.minToolLevel)}*`,
          `│ Biaya  : *${formatCompactRupiah(ov.costMoney)}* + ${formatItemList(ov.materials)}`,
          `│ Dompet : ${formatCompactRupiah(ov.moneyBalance)}`,
          `│ Batu Tempa Alkemis : ${String(ov.forgeStoneCount)} pcs`,
          "╰─────────────────────────╯",
          "",
          ...toolBlocks,
          "",
          "*Tier Peluang Normal:* Rare (62%) | Epic (28%) | Mythic (10%)",
          "*Dengan Batu Tempa (`.enchant <alat> batu`):* Rare (27%) | Epic (45%) | Mythic (28%)",
          "*Cara Tempa:* Ketik `.enchant <sword|armor|pickaxe|fishingrod> [batu]`",
          "_Re-roll menggantikan efek enchant sebelumnya di alat tersebut._",
        ].join("\n"),
      );
      return;
    }

    const arg1 = (context.args[1] ?? "").trim().toLowerCase();
    const useAlchemyStone =
      arg1 === "batu" || arg1 === "batutempa" || arg1 === "stone" || arg1 === "alkemis";
    const tool = normalizeToolType(rawArg);
    if (!tool) {
      await context.reply(
        "Alat tidak dikenal! Pilih salah satu: `sword`, `armor`, `pickaxe`, atau `fishingrod`.\nContoh: *.enchant sword* atau *.enchant sword batu*",
      );
      return;
    }

    const res = await rpgInfiniteService.enchantTool(context.chatJid, sender, tool, useAlchemyStone);
    await context.reply(
      [
        "*── [ TEMPA ENCHANT BERHASIL! ] ──*",
        `${tagOf(sender)} menempakan aura sihir ke alatnya!`,
        `• Alat       : *${res.toolLabel}* (Lv.${String(res.toolLevel)})`,
        ...(res.usedForgeStone ? ["• Katalis    : ✨ *Batu Tempa Alkemis* (Boost Peluang Tinggi!)"] : []),
        ...(res.previousEnchantTag ? [`• Sebelumnya : ~${res.previousEnchantTag}~`] : []),
        `• Enchant    : *${res.tag}* (${res.tierLabel})`,
        `• Efek Aktif : ${res.effect}`,
        `• Biaya      : -${formatRupiah(res.moneySpent)} | ${formatItemList(res.materialsSpent)}`,
        `• Bonus XP   : +${String(res.xpGained)} XP`,
        `• Sisa Dompet: ${formatRupiah(res.currentMoney)}`,
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menempakan enchant alat."));
  }
}

async function handlePakaiAlkemis(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const rawItem = (context.args[0] ?? "").trim().toLowerCase();
  if (!rawItem || rawItem === "list" || rawItem === "info") {
    await context.reply(
      [
        "*── [ GUNAKAN ITEM LAB ALKEMIS ] ──*",
        "• `.pakai elixir` — Pulihkan HP 100/100 & sembuh UGD seketika",
        "• `.pakai kapsulpet <pet> [jml]` — +3.000 EXP langsung ke Pet",
        "• `.pakai jampasir <aksi>` — Reset 1 cooldown aksi RPG (CD pakai 18 jam)",
        "• `.enchant <alat> batu` — Gunakan Batu Tempa untuk naikkan peluang Epic/Mythic",
        "",
        "_Racik item baru di Lab Alkemis lewat *.racik*_!",
      ].join("\n"),
    );
    return;
  }

  const arg1 = context.args[1];
  const arg2 = context.args[2];
  let quantity = 1;
  let targetArg = arg1;
  if (arg2 && /^\d+$/.test(arg2)) {
    quantity = Number.parseInt(arg2, 10);
  } else if (arg1 && /^\d+$/.test(arg1) && arg2) {
    quantity = Number.parseInt(arg1, 10);
    targetArg = arg2;
  }

  try {
    const sender = await resolveSender(context);
    const res = await rpgInfiniteService.useAlchemyItem(
      context.chatJid,
      sender,
      rawItem,
      targetArg,
      quantity,
    );
    await context.reply(
      [
        "*── [ ITEM ALKEMIS DIGUNAKAN ] ──*",
        `${tagOf(sender)} memakai ${String(res.quantityUsed)}x *${res.itemLabel}*!`,
        `• Efek       : ${res.summaryText}`,
        `• Sisa Stok  : ${String(res.remainingOwned)} pcs`,
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menggunakan item alkemis."));
  }
}

async function handleRacik(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const sub = (context.args[0] ?? "").trim().toLowerCase();

  if (sub === "pakai" || sub === "use" || sub === "minum") {
    await handlePakaiAlkemis({
      ...context,
      args: context.args.slice(1),
    });
    return;
  }

  if (!sub || sub === "list" || sub === "daftar" || sub === "menu") {
    const recipes = rpgInfiniteService.listAlchemyRecipes();
    const blocks = recipes.map((r, idx) => {
      const ings = Object.entries(r.ingredients)
        .map(([k, v]) => `${String(v)} ${k}`)
        .join(" + ");
      return [
        `*${String(idx + 1)}. ${r.label}* (\`${r.id}\`)`,
        `  ├ Bahan : ${ings}`,
        `  └ Efek  : ${r.effectDesc}`,
      ].join("\n");
    });

    await context.reply(
      [
        "╭─〔 LAB ALKEMIS (.RACIK) 〕─╮",
        "│ Olah hasil kebun, tambang & buruan",
        "│ menjadi item langka anti-toko!",
        "╰──────────────────────────╯",
        "",
        ...blocks,
        "",
        "*Perintah Cepat:*",
        "• `.racik <elixir|kapsulpet|batutempa|jampasir> [jml]`",
        "• `.pakai <elixir|kapsulpet|jampasir> [target]`",
      ].join("\n"),
    );
    return;
  }

  const qtyArg = context.args[1];
  const qty = qtyArg ? Number.parseInt(qtyArg, 10) : 1;
  if (!Number.isInteger(qty) || qty <= 0) {
    await context.reply("Jumlah racikan harus bilangan bulat positif (contoh: *.racik elixir 2*).");
    return;
  }

  try {
    const sender = await resolveSender(context);
    const res = await rpgInfiniteService.craftAlchemyBatch(context.chatJid, sender, sub, qty);
    await context.reply(
      [
        "*── [ RACIKAN ALKEMIS BERHASIL! ] ──*",
        `${tagOf(sender)} selesai meracik di Lab Alkemis!`,
        `• Hasil      : ${String(res.quantity)}x *${res.recipeLabel}* (\`${res.recipeId}\`)`,
        `• Bahan Pakai: ${formatItemList(res.ingredientsUsed)}`,
        `• Kegunaan   : ${res.effectDesc}`,
        `• XP Racik   : +${String(res.xpGained)} XP`,
        `• Total Stok : ${String(res.totalOwned)} pcs`,
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal meracik bahan alkemis."));
  }
}

async function handleOpenCrate(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const crate = normalizeCrateType(context.args[0]);
  if (!crate) {
    await context.reply(
      "Format salah.\nGunakan: .open <common|uncommon|mythic|legendary> [jumlah]\nContoh: .open common 2",
    );
    return;
  }

  const qtyArg = context.args[1];
  const qty = qtyArg ? Number.parseInt(qtyArg, 10) : 1;
  if (!Number.isInteger(qty) || qty <= 0) {
    await context.reply("Jumlah peti harus bilangan bulat positif.");
    return;
  }

  try {
    const sender = await resolveSender(context);
    const res = await rpgInfiniteService.openCrate(context.chatJid, sender, crate, qty);
    const petLines = res.petsGained.map((p) =>
      p.unlocked
        ? `• PET BARU! *${p.petLabel}* (Lv.${String(p.newLevel)}) masuk kandang!`
        : `• PET LEVEL UP! *${p.petLabel}* naik ke Lv.${String(p.newLevel)}!`,
    );

    await context.reply(
      [
        "*── [ GACHA PETI BERHASIL ] ──*",
        `Dibuka : ${String(res.openedCount)}x *${res.crateLabel}*`,
        "",
        `• Uang     : +${formatRupiah(res.moneyGained)}`,
        `• XP       : +${String(res.xpGained)} XP`,
        `• Item     : ${formatItemList(res.itemsGained)}`,
        ...petLines,
        `• Dompetmu : ${formatRupiah(res.currentMoney)}`,
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membuka peti gacha."));
  }
}

function parsePetCareCountArg(raw: string | undefined): number | "all" | null {
  if (!raw || raw.trim().length === 0) return 1;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "all" || normalized === "semua" || normalized === "max" || normalized === "maks") {
    return "all";
  }
  if (!/^\d+$/.test(normalized)) return null;
  const qty = Number.parseInt(normalized, 10);
  if (!Number.isInteger(qty) || qty <= 0) return null;
  return qty;
}

function parsePetCareArgs(args: readonly string[]): {
  pet: PetType;
  quantity: number | "all";
} | null {
  const firstPet = normalizePetType(args[0]);
  const secondPet = normalizePetType(args[1]);
  if (firstPet) {
    const quantity = parsePetCareCountArg(args[1]);
    return quantity !== null ? { pet: firstPet, quantity } : null;
  }
  if (secondPet) {
    const quantity = parsePetCareCountArg(args[0]);
    return quantity !== null ? { pet: secondPet, quantity } : null;
  }
  return null;
}

async function handlePetCare(context: CommandContext, mode: "feed" | "ramuan"): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const parsed = parsePetCareArgs(context.args);
  if (!parsed) {
    await context.reply(
      [
        "Format salah.",
        `Gunakan: .${mode} <pet> [jumlah|all]  (atau .${mode} [jumlah|all] <pet>)`,
        `Contoh: .${mode} naga 10  |  .${mode} naga all  |  .${mode} 5 phonix`,
      ].join("\n"),
    );
    return;
  }

  try {
    const sender = await resolveSender(context);
    const res = await rpgInfiniteService.careForPet(
      context.chatJid,
      sender,
      parsed.pet,
      mode,
      parsed.quantity,
    );
    const expSuffix =
      res.newLevel >= MAX_PET_LEVEL
        ? `MAX${res.expGained > 0 ? ` (+${res.expGained.toLocaleString("id-ID")} EXP)` : ""}`
        : `EXP ${res.exp.toLocaleString("id-ID")}/${res.neededExp.toLocaleString("id-ID")}${res.expGained > 0 ? ` (+${res.expGained.toLocaleString("id-ID")})` : ""}`;
    const levelDelta = res.newLevel - res.oldLevel;
    const levelNote =
      levelDelta > 0
        ? `Lv.${String(res.oldLevel)} -> *Lv.${String(res.newLevel)}* (NAIK ${String(levelDelta)} LV! | ${expSuffix})`
        : `Lv.${String(res.newLevel)}/${String(MAX_PET_LEVEL)} (${expSuffix})`;
    const supplyLabel = mode === "feed" ? "Pakan Pet" : "Ramuan Kuat Pet";
    const usageNote = `${String(res.usedCount)}x ${supplyLabel}${res.stoppedAtMax ? " (otomatis berhenti di Lv.50 MAX)" : ""}`;

    await context.reply(
      [
        mode === "feed" ? "*── [ BERI MAKAN PET ] ──*" : "*── [ RAMUAN KUAT PET ] ──*",
        `• Pet       : *${res.petLabel}*`,
        `• Pemakaian : ${usageNote}`,
        `• Status    : ${levelNote}`,
        `• Kenyang   : ${String(res.hunger)}%`,
        `• Sisa Stok : ${String(res.remainingSupply)}`,
        ...(res.readyEvoName
          ? [`✨ *Siap Evolusi!* Ketik *.evolusi ${res.pet}* untuk berevolusi menjadi *${res.readyEvoName}*!`]
          : []),
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal merawat pet."));
  }
}

async function handleEvolusi(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const rawArg = (context.args[0] ?? "").trim().toLowerCase();

  try {
    const sender = await resolveSender(context);
    if (!rawArg || rawArg === "list" || rawArg === "info" || rawArg === "daftar") {
      const ov = await rpgInfiniteService.getPetEvolutionOverview(context.chatJid, sender);
      const petBlocks = ov.entries.map((e, idx) => {
        const header = e.owned
          ? `*${String(idx + 1)}. ${e.currentName}* (\`${e.id}\`) — Lv.${String(e.level)} | Stage ${String(e.stage)}/${String(MAX_PET_STAGE)} | Power ${String(e.currentPower)}`
          : `*${String(idx + 1)}. ${e.currentName}* (\`${e.id}\`) — _Belum dimiliki_`;
        const pathLine = `  ├ Jalur : ${e.stages.map((s) => `${s.name} (Lv.${String(s.minPetLevel)})`).join(" -> ")}`;
        const perkLine = `  ├ Perk  : ${e.perkTitle} (${e.currentPerk})`;
        const nextLine = e.nextStage
          ? `  └ Next  : *${e.nextStage.name}* | Syarat Lv.${String(e.nextStage.minPetLevel)} | ${formatCompactRupiah(e.nextStage.costMoney)} + ${formatItemList(e.nextStage.materials)} ${e.nextStage.readyAllRequirements ? "✅ *SIAP*" : e.nextStage.readyByLevel ? "⚠️ Bahan/Uang kurang" : ""}`
          : `  └ Next  : *Maksimal (Stage ${String(MAX_PET_STAGE)} Celestial)* ✨`;
        return [header, pathLine, perkLine, nextLine].join("\n");
      });

      await context.reply(
        [
          "╭─〔 EVOLUSI PET (MANUAL) 〕─╮",
          `│ Pemilik : ${tagOf(sender)}`,
          `│ Dompet  : ${formatCompactRupiah(ov.moneyBalance)}`,
          `│ Maks Lv : Lv.${String(MAX_PET_LEVEL)} (${String(MAX_PET_STAGE)} Tahap Evo)`,
          "╰──────────────────────────╯",
          "",
          ...petBlocks,
          "",
          "*Cara Evolusi:* Ketik `.evolusi <pet>` (contoh: `.evolusi phonix`)",
        ].join("\n"),
        { mentions: [sender] },
      );
      return;
    }

    const pet = normalizePetType(rawArg);
    if (!pet) {
      await context.reply(
        "Pet tidak dikenal. Gunakan *.evolusi* untuk lihat jalur evolusi, atau *.evolusi <kucing|kyubi|centaur|griffin|naga|phonix>*.",
      );
      return;
    }

    const res = await rpgInfiniteService.evolvePet(context.chatJid, sender, pet);
    await context.reply(
      [
        "*── [ EVOLUSI PET BERHASIL! ] ──*",
        `${tagOf(sender)} mengevolusikan pet andalannya!`,
        `• Transformasi : *${res.oldName}* ➔ *${res.newName}*`,
        `• Stage        : Stage ${String(res.oldStage)} ➔ *Stage ${String(res.newStage)}/${String(MAX_PET_STAGE)}* (Lv.${String(res.petLevel)})`,
        `• Power Pet    : ${String(res.oldPower)} ➔ *${String(res.newPower)}*`,
        `• Perk Aktif   : *${res.perkTitle}* (${res.perkSummary})`,
        `• Biaya Ritual : -${formatRupiah(res.moneySpent)} | ${formatItemList(res.materialsSpent)}`,
        `• Bonus XP     : +${String(res.xpGained)} XP`,
        `• Dompetmu     : ${formatRupiah(res.currentMoney)}`,
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses evolusi pet."));
  }
}

async function handleBossListOrFight(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const rawArg = (context.args[0] ?? "").trim().toLowerCase();
  if (rawArg && rawArg !== "list" && rawArg !== "info") {
    const mapped = normalizeBossFightId(rawArg);
    if (!mapped) {
      await context.reply(
        `Boss *${rawArg}* tidak dikenal! Ketik *.fight* untuk melihat daftar semua solo boss.`,
      );
      return;
    }
    await handleBossFight(context, mapped);
    return;
  }

  try {
    const sender = await resolveSender(context);
    const overview = await rpgInfiniteService.getSoloBossOverview(context.chatJid, sender);
    const lines = overview.bosses.map((b) => {
      const cdText =
        b.remainingMs > 0 ? `⏳ CD ${formatRemainingDuration(b.remainingMs)}` : "✅ Siap";
      const reqText = b.minGearLevel
        ? b.eligible
          ? ` | Gear Min Lv.${String(b.minGearLevel)} ✓`
          : ` | 🔒 Min Sword & Armor Lv.${String(b.minGearLevel)}`
        : "";
      return `• *${b.command}* — ${b.bossName} (Power ${b.powerRange} · CD ${b.cooldownLabel}) · ${cdText}${reqText}`;
    });
    await context.reply(
      [
        "*── [ ARENA SOLO BOSS RPG ] ──*",
        `Penantang : ${tagOf(sender)} (Power ~*${String(overview.playerPower)}* | Sword Lv.${String(overview.swordLevel)} · Armor Lv.${String(overview.armorLevel)})`,
        "",
        ...lines,
        "",
        "Ketik perintah boss (cth: *.fightnaga*, *.fighttitan*, *.fightoverlord*) atau *.fight <nama>*!",
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memuat daftar solo boss."));
  }
}

async function handleBossFight(context: CommandContext, bossId: BossFightId): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const res = await rpgInfiniteService.fightBoss(context.chatJid, sender, bossId);
    const bannerAlerts: string[] = [];
    if (res.evolved && res.evolvedFrom) {
      bannerAlerts.push(`⚡ *BOSS EVOLVED!* ${res.evolvedFrom} berevolusi menjadi *${res.bossName}*!`);
    } else if (res.autoWon) {
      bannerAlerts.push(`🛡️ *AUTO-WIN!* Armor & Pedangmu terlalu tangguh — *${res.bossName}* takluk seketika!`);
    }

    if (!res.won) {
      const lowDurTip =
        res.swordDurabilityAfter <= 20 || res.armorDurabilityAfter <= 20
          ? "_⚠️ Durability alat menipis/habis! Segera .repair all agar bonus ATK/DEF aktif kembali._"
          : "_Tips: .craft/.upgrade sword & armor, upgrade .evolusi pet, lalu .heal sebelum menantang ulang!_";
      await context.reply(
        [
          "*── [ KALAH LAWAN BOSS ] ──*",
          ...bannerAlerts,
          `${tagOf(sender)} kalah melawan *${res.bossName}*!`,
          `• Power Kamu : ${String(res.playerPower)} vs Boss ${String(res.bossPower)}`,
          `• HP Berkurang: -${String(res.hpLost)} (Sisa ${String(res.hpAfter)}/100)`,
          ...(res.enchantNote ? [`• Proteksi    : ${res.enchantNote}`] : []),
          `• Durability  : Sword ${String(res.swordDurabilityAfter)}% | Armor ${String(res.armorDurabilityAfter)}%`,
          `• XP Hiburan : +${String(res.xpGained)} XP`,
          "",
          lowDurTip,
        ].join("\n"),
        { mentions: [sender] },
      );
      return;
    }

    const materialLine =
      res.materialsGained && Object.keys(res.materialsGained).length > 0
        ? [`• Material    : ${formatItemList(res.materialsGained)}`]
        : [];

    await context.reply(
      [
        "*── [ BOSS DIKALAHKAN! ] ──*",
        ...bannerAlerts,
        `${tagOf(sender)} menumbangkan *${res.bossName}*!`,
        `• Power Kamu : ${String(res.playerPower)} vs Boss ${String(res.bossPower)}`,
        ...(res.perkNote ? [`• Perk Pet   : ${res.perkNote}`] : []),
        ...(res.enchantNote ? [`• Enchant    : ${res.enchantNote}`] : []),
        "",
        `• Hadiah Uang : +${formatRupiah(res.moneyGained)}`,
        `• XP Didapat  : +${String(res.xpGained)} XP`,
        `• Bonus Peti  : ${res.crateGained ? `1x ${res.crateGained} crate` : "Tidak drop"}`,
        ...materialLine,
        ...(res.petDropped
          ? [`• RARE DROP! Pet *${res.petDisplayName}* kini Lv.${String(res.petNewLevel)}!`]
          : []),
        `• Sisa HP     : ${String(res.hpAfter)}/100`,
        `• Durability  : Sword ${String(res.swordDurabilityAfter)}% | Armor ${String(res.armorDurabilityAfter)}%`,
        ...(res.swordDurabilityAfter <= 20 || res.armorDurabilityAfter <= 20
          ? ["_⚠️ Alat mulai aus — gunakan .repair all sebelum rusak total (0%)!_"]
          : []),
        `• Dompetmu    : ${formatRupiah(res.currentMoney)}`,
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal melawan boss."));
  }
}

async function handleBusiness(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;

  const rawTargets: string[] = [...context.mentionedJids];
  if (rawTargets.length === 0 && context.quoted?.participantJid) {
    rawTargets.push(context.quoted.participantJid);
  }
  if (rawTargets.length === 0) {
    await context.reply(
      [
        "*── [ PATUNGAN BISNIS GRUP ] ──*",
        `Modal per orang: ${formatRupiah(BUSINESS_CAPITAL_PER_PERSON)}`,
        "Tag 1 sampai 3 teman grup untuk patungan bisnis!",
        "Contoh: .berbisnis @teman1 @teman2",
      ].join("\n"),
    );
    return;
  }

  try {
    const sender = await resolveSender(context);
    const botJids = getBotCanonicalJids(context.socket);
    const resolvedPartners: string[] = [];

    for (const raw of rawTargets) {
      const canonical = await identityResolverService.resolveCanonicalUserJid(
        context.socket,
        context.chatJid,
        normalizeUserJid(raw),
      );
      if (botJids.has(canonical)) {
        await context.reply("Bot tidak bisa diajak patungan bisnis, tag member grup lain ya!");
        return;
      }
      resolvedPartners.push(canonical);
    }

    const res = await rpgGroupInteractionService.runGroupBusiness(
      context.chatJid,
      sender,
      resolvedPartners,
    );
    const teamTags = res.participants.map(tagOf).join(", ");

    await context.reply(
      [
        res.profitable ? "*── [ BISNIS UNTUNG BESAR ] ──*" : "*── [ BISNIS KENA KOREKSI ] ──*",
        `Usaha  : *${res.ventureName}*`,
        `Mitra  : ${teamTags}`,
        "",
        res.profitable
          ? `• Profit per Orang : +${formatRupiah(res.netDeltaPerPerson)}`
          : `• Rugi per Orang   : -${formatRupiah(absBigInt(res.netDeltaPerPerson))}`,
        `• XP per Orang     : +${String(res.xpGained)} XP`,
      ].join("\n"),
      { mentions: res.participants },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses patungan bisnis."));
  }
}

async function handleDungeon(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const sub = (context.args[0] ?? "").trim().toLowerCase();

  try {
    const sender = await resolveSender(context);

    if (sub === "join" || sub === "gabung") {
      const lobby = await rpgGroupInteractionService.joinDungeonLobby(context.chatJid, sender);
      const list = lobby.players.map((p, idx) => `${String(idx + 1)}. ${tagOf(p)}`).join("\n");
      await context.reply(
        [
          "*── [ LOBBY DUNGEON CO-OP ] ──*",
          `${tagOf(sender)} bergabung ke tim raid!`,
          "",
          `Anggota (${String(lobby.players.length)}/4):`,
          list,
          "",
          "Host ketik *.dungeon mulai* jika sudah siap!",
        ].join("\n"),
        { mentions: lobby.players },
      );
      return;
    }

    if (sub === "batal" || sub === "keluar" || sub === "cancel") {
      rpgGroupInteractionService.cancelDungeonLobby(context.chatJid, sender);
      await context.reply("Lobby dungeon telah diperbarui/dibatalkan.");
      return;
    }

    if (sub === "mulai" || sub === "start") {
      const res = await rpgGroupInteractionService.startDungeonRaid(context.chatJid, sender);
      const mentions = res.members.map((m) => m.userJid);
      const memberLines = res.members.map((m) => {
        if (!res.won) {
          return `• ${tagOf(m.userJid)}: +${String(m.xpGained)} XP | HP -${String(m.hpLost)} (${String(m.hpAfter)}/100)`;
        }
        const lootItems = Object.keys(m.itemsGained).length > 0 ? formatItemList(m.itemsGained) : null;
        const baseLine = `• ${tagOf(m.userJid)}: +${formatRupiah(m.moneyGained)} | +${String(m.xpGained)} XP | ${m.crateGained ? `1x ${m.crateGained}` : "-"} | HP ${String(m.hpAfter)}/100`;
        return lootItems ? `${baseLine}\n  └ Drop: ${lootItems}` : baseLine;
      });

      await context.reply(
        [
          res.won ? "*── [ DUNGEON CLEARED! ] ──*" : "*── [ RAID DUNGEON GAGAL ] ──*",
          ...(res.berserk
            ? ["🔥 *MODE BERSERK!* Boss murka (+Loot 2x, Peti Mythic & Drop Langka!)"]
            : []),
          `Boss  : *${res.bossName}*`,
          `Power : Tim ${String(res.teamPower)} vs Boss ${String(res.bossPower)}`,
          "",
          ...memberLines,
        ].join("\n"),
        { mentions },
      );
      return;
    }

    const { created, lobby } = await rpgGroupInteractionService.createOrInspectDungeonLobby(
      context.chatJid,
      sender,
    );
    const list = lobby.players.map((p, idx) => `${String(idx + 1)}. ${tagOf(p)}`).join("\n");
    await context.reply(
      [
        created ? "*── [ LOBBY DUNGEON DIBUAT ] ──*" : "*── [ LOBBY DUNGEON AKTIF ] ──*",
        `Host : ${tagOf(lobby.hostJid)}`,
        "",
        `Anggota (${String(lobby.players.length)}/4):`,
        list,
        "",
        "Perintah:",
        "• .dungeon join  (gabung ke tim)",
        "• .dungeon mulai (mulai raid sekarang)",
        "• .dungeon batal (batal/keluar lobby)",
      ].join("\n"),
      { mentions: lobby.players },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses dungeon."));
  }
}

async function handleAttack(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;

  let rawTarget: string | null = null;
  if (context.mentionedJids[0]) {
    rawTarget = normalizeUserJid(context.mentionedJids[0]);
  } else if (context.quoted?.participantJid) {
    rawTarget = normalizeUserJid(context.quoted.participantJid);
  } else if (context.args[0]) {
    const rawNum = context.args[0].replace(/^@/, "").trim();
    if (/^\d{8,15}$/.test(rawNum)) {
      rawTarget = normalizeUserJid(`${rawNum}@s.whatsapp.net`);
    }
  }

  if (!rawTarget) {
    await context.reply("Tag atau reply target yang mau diserang!\nContoh: .serang @user");
    return;
  }

  try {
    const sender = await resolveSender(context);
    const target = await identityResolverService.resolveCanonicalUserJid(
      context.socket,
      context.chatJid,
      rawTarget,
    );
    const botJids = getBotCanonicalJids(context.socket);
    if (botJids.has(target)) {
      await context.reply("Bot memakai armor kebal abadi, cari target member lain ya!");
      return;
    }

    const res = await rpgGroupInteractionService.attackPlayer(context.chatJid, sender, target);
    if (!res.success) {
      await context.reply(
        [
          "*── [ SERANGAN DITANGKIS! ] ──*",
          `${tagOf(sender)} menyerang ${tagOf(target)}, tapi armor lawan terlalu tebal!`,
          `• Power : ${String(res.attackerPower)} vs Defense ${String(res.defenderPower)}`,
          `• HP Kamu kena serangan balik -> ${String(res.attackerHpAfter)}/100`,
        ].join("\n"),
        { mentions: [sender, target] },
      );
      return;
    }

    const attackCaption = [
      "*── [ SERANGAN BERHASIL! ] ──*",
      `${tagOf(sender)} menghajar ${tagOf(target)} dan merampas dompetnya!`,
      `• Power      : ${String(res.attackerPower)} vs Defense ${String(res.defenderPower)}`,
      `• Damage     : -${String(res.damageDealt)} HP`,
      `• Rampasan   : +${formatRupiah(res.moneyLooted)}`,
      `• Dompetmu   : ${formatRupiah(res.attackerMoney)}`,
      ...(res.sentToUgd
        ? [
            "",
            `Korban tumbang & masuk *UGD ${String(res.ugdMinutes)} menit* (kebal serangan anti-bully sampai pulih).`,
          ]
        : [`• Sisa HP Korban : ${String(res.targetHpAfter)}/100`]),
    ].join("\n");

    if (res.sentToUgd) {
      await sendEventBannerOrReply(context, {
        scene: "masuk_ugd",
        headline: "KORBAN MASUK UGD!",
        subjectName: target.split("@")[0] ?? "Korban",
        details: [
          `Damage Masuk: -${String(res.damageDealt)} HP`,
          `Dirawat UGD: ${String(res.ugdMinutes)} Menit`,
          `Dompet Dirampas: ${formatCompactRupiah(res.moneyLooted)}`,
        ],
        targetUserJid: target,
        caption: attackCaption,
        mentions: [sender, target],
      });
      return;
    }

    await context.reply(attackCaption, { mentions: [sender, target] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menyerang target."));
  }
}

export const rpgInfiniteCommands: CommandDefinition[] = [
  { name: "inventory", aliases: ["inv", "tas"], execute: handleInventory },
  { name: "kandang", aliases: ["pet", "pets"], execute: handleKandang },
  { name: "petshop", aliases: ["tokopet", "adopsipet"], execute: handlePetShop },
  { name: "telurpet", aliases: ["tetaspet", "eggpet"], execute: handleTelurPet },
  { name: "ekspedisipet", aliases: ["petekspedisi", "kirimpet"], execute: handleEkspedisiPet },
  { name: "heal", execute: handleHeal },
  { name: "adventure", aliases: ["petualangan", "adv"], execute: handleAdventure },
  { name: "nebang", execute: (ctx) => handleGather(ctx, "nebang") },
  { name: "berkebon", aliases: ["berkebun"], execute: (ctx) => handleGather(ctx, "berkebon") },
  { name: "masak", aliases: ["cook"], execute: handleCook },
  { name: "racik", aliases: ["alkemis", "alchemy", "racikbahan"], execute: handleRacik },
  { name: "pakai", aliases: ["usealkemis", "pakairacik"], execute: handlePakaiAlkemis },
  { name: "shop", aliases: ["toko"], execute: handleShop },
  { name: "craft", execute: (ctx) => handleForge(ctx, "craft") },
  { name: "upgrade", execute: (ctx) => handleForge(ctx, "upgrade") },
  { name: "enchant", aliases: ["tempa", "tempaalat"], execute: handleEnchant },
  { name: "repair", aliases: ["perbaikialat"], execute: handleRepair },
  { name: "open", aliases: ["gacha", "bukapeti"], execute: handleOpenCrate },
  { name: "feed", execute: (ctx) => handlePetCare(ctx, "feed") },
  { name: "ramuan", execute: (ctx) => handlePetCare(ctx, "ramuan") },
  { name: "evolusi", aliases: ["evolve", "evo"], execute: handleEvolusi },
  { name: "fight", aliases: ["bosslist", "soloboss"], execute: handleBossListOrFight },
  { name: "fightkucing", execute: (ctx) => handleBossFight(ctx, "kucing") },
  { name: "fightkyubi", execute: (ctx) => handleBossFight(ctx, "kyubi") },
  { name: "fightcentaur", execute: (ctx) => handleBossFight(ctx, "centaur") },
  { name: "fightgriffin", execute: (ctx) => handleBossFight(ctx, "griffin") },
  { name: "fightnaga", execute: (ctx) => handleBossFight(ctx, "naga") },
  {
    name: "fightphonix",
    aliases: ["fightphoenix", "fightponix"],
    execute: (ctx) => handleBossFight(ctx, "phonix"),
  },
  { name: "fighttitan", execute: (ctx) => handleBossFight(ctx, "titan") },
  { name: "fightmonarch", execute: (ctx) => handleBossFight(ctx, "monarch") },
  {
    name: "fightoverlord",
    aliases: ["fightchronos"],
    execute: (ctx) => handleBossFight(ctx, "overlord"),
  },
  { name: "berbisnis", aliases: ["bisnis"], execute: handleBusiness },
  { name: "dungeon", execute: handleDungeon },
  { name: "serang", aliases: ["membunuh"], execute: handleAttack },
];
