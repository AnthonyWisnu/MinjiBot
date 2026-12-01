import { gachaCardService } from "../../../services/media/gachaCard.service";
import { rpgExpansionService } from "../../../services/rpg/rpgExpansion.service";
import type { CommandContext } from "../../../types/command";
import { formatCompactRupiah, formatRupiah } from "../../../utils/currency";
import { isBotUserJid } from "../../../utils/jid";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveGroup, resolveSender, tagOf, resolveMentionedTarget } from "./expansionContext";

export async function handleGachaKartu(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const rawCount = (context.args[0] ?? "").trim().toLowerCase();
  let count = 1;
  if (rawCount) {
    if (!/^\d+$/.test(rawCount)) {
      await context.reply("Format: *.gachakartu [1-10]*\nContoh: .gachakartu atau .gachakartu 5");
      return;
    }
    count = Number.parseInt(rawCount, 10);
  }

  try {
    const sender = await resolveSender(context);
    const res = await rpgExpansionService.pullGachaCardBatch(context.chatJid, sender, count);
    const trimmedName = context.message.pushName?.trim();
    const ownerLabel =
      trimmedName && trimmedName.length > 0 ? trimmedName : (sender.split("@")[0] ?? "Member");

    const imageBuffer = await gachaCardService.renderCard({
      card: res.featuredPull.card,
      ownerLabel,
      isNew: res.featuredPull.isNew,
      ownedCopies: res.featuredPull.ownedCopies,
      cashbackMoney: res.featuredPull.cashback,
    });

    let caption: string;
    if (res.count === 1) {
      const only = res.featuredPull;
      const dupLine = only.isNew
        ? "Status : *KARTU BARU!*"
        : `Status : Duplikat (x${String(only.ownedCopies)}) -> Cashback +${formatRupiah(only.cashback)}`;
      caption = [
        "*── [ GACHA KARTU KOLEKSI ] ──*",
        `Kolektor: ${tagOf(sender)}`,
        `Kartu   : *[${only.card.rarity}] ${only.card.name}* (#${only.card.serial})`,
        `Power   : ${String(only.card.power)}`,
        dupLine,
        `Koleksi : ${String(res.uniqueOwned)} / ${String(res.totalCatalog)} unik (+${String(res.xpAwarded)} XP)`,
        `Biaya   : ${formatCompactRupiah(res.totalCost)} | Dompet: ${formatCompactRupiah(res.currentMoney)}`,
      ].join("\n");
    } else {
      const pullLines = res.pulls.map((p, idx) => {
        const tag = p.isNew
          ? " *BARU!*"
          : `Dup x${String(p.ownedCopies)} (+${formatCompactRupiah(p.cashback)})`;
        return `${String(idx + 1)}. *[${p.card.rarity}] ${p.card.name}* (#${p.card.serial}), ${tag}`;
      });
      const netStr =
        res.netDelta >= 0n
          ? `+${formatCompactRupiah(res.netDelta)}`
          : `-${formatCompactRupiah(-res.netDelta)}`;
      caption = [
        `*── [ MULTI-GACHA ${String(res.count)}x KARTU ] ──*`,
        `Kolektor : ${tagOf(sender)}`,
        `Highlight: *[${res.featuredPull.card.rarity}] ${res.featuredPull.card.name}* (PWR ${String(res.featuredPull.card.power)})`,
        "",
        ...pullLines,
        "",
        `Biaya    : ${formatCompactRupiah(res.totalCost)} | Cashback: +${formatCompactRupiah(res.totalCashback)} (Net ${netStr})`,
        `Koleksi  : ${String(res.uniqueOwned)} / ${String(res.totalCatalog)} unik (+${String(res.xpAwarded)} XP)`,
        `Dompet   : ${formatCompactRupiah(res.currentMoney)}`,
      ].join("\n");
    }

    await context.socket.sendMessage(
      context.chatJid,
      {
        image: imageBuffer,
        caption,
        mentions: [sender],
      },
      { quoted: context.message },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal melakukan gacha kartu."));
  }
}

export async function handleKoleksi(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const col = await rpgExpansionService.getCardCollection(context.chatJid, sender);
    const fmt = (e: (typeof col.entries)[number]) =>
      `- #${e.card.serial} *[${e.card.rarity}] ${e.card.name}* x${String(e.count)} (PWR ${String(e.card.power)})`;
    const cardLines = col.entries.length > 0 ? col.entries.map(fmt) : ["Belum punya kartu musiman. Ketik .gachakartu."];
    const album = col.albumEntries ?? [];
    const albumLines = album.length > 0 ? album.slice(0, 15).map(fmt) : ["Museum lintas Season masih kosong."];

    await context.reply(
      [
        "*[ ALBUM & MUSEUM KARTU ]*",
        `Kolektor: ${tagOf(sender)}`,
        `Musim Ini: ${String(col.uniqueOwned)} / ${String(col.totalCatalog)} unik (${String(col.totalCopies)} lbr | Power ${String(col.totalPower)})`,
        `Museum Lintas Season: ${String(col.albumUniqueOwned ?? 0)} / ${String(col.totalCatalog)} unik (${String(col.albumTotalCopies ?? 0)} lbr)`,
        "",
        "*Kartu Musim Ini:*",
        ...cardLines,
        "",
        "*Museum Permanen (Lintas Season):*",
        ...albumLines,
        "",
        "Perintah: .gachakartu | .trade @user <kode> <jml>",
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membuka album koleksi."));
  }
}

export async function handleTrade(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const target = await resolveMentionedTarget(context);
  const nonMentionArgs = context.args.filter((a) => !a.startsWith("@"));
  const rawItem = nonMentionArgs[0];
  const rawQty = nonMentionArgs[1];
  const qty = rawQty ? Number.parseInt(rawQty, 10) : 1;

  if (!target || !rawItem || !Number.isInteger(qty) || qty <= 0) {
    await context.reply(
      "Format: .trade @user <item/crate/nomor_kartu> [jumlah]\nContoh:\n- .trade @user berlian 2\n- .trade @user mythic 1\n- .trade @user 015 1",
    );
    return;
  }

  try {
    const sender = await resolveSender(context);
    if (
      isBotUserJid(
        context.socket,
        context.mentionedJids[0],
        context.quoted?.participantJid,
        target,
      )
    ) {
      await context.reply("Tidak bisa mengirim item barter ke bot.");
      return;
    }

    const res = await rpgExpansionService.tradeItem(
      context.chatJid,
      sender,
      target,
      rawItem,
      qty,
    );
    await context.reply(
      [
        "*── [ BARTER BERHASIL ] ──*",
        `Pengirim: ${tagOf(sender)}`,
        `Penerima: ${tagOf(target)}`,
        `Barang  : *${res.itemLabel}* x${String(res.quantity)}`,
        `Sisa Pengirim: ${String(res.senderRemaining)}`,
        `Total Penerima: ${String(res.recipientTotal)}`,
      ].join("\n"),
      { mentions: [sender, target] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses barter item."));
  }
}
