import { rpgExpansionService } from "../../../services/rpg/rpgExpansion.service";
import { PROPERTY_SELL_REFUND_PERCENT } from "../../../services/rpg/rpgExpansionCatalog";
import type { CommandContext } from "../../../types/command";
import {
  formatCompactRupiah,
  formatRemainingDuration,
  formatRupiah,
} from "../../../utils/currency";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { WEALTH_TAX_DESCRIPTION } from "../../formatters/wealthTax.formatter";
import { ensureActiveGroup, resolveSender, tagOf } from "./expansionContext";

export async function handleProperti(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const overview = await rpgExpansionService.getPropertiesOverview(context.chatJid, sender);
    const dailyIncome = overview.totalHourlyIncome * 24n;

    const listLines = overview.items.map((item, idx) => {
      const perDay = item.spec.incomePerHour * 24n;
      const ownedBadge =
        item.owned > 0
          ? `*${String(item.owned)}/${String(item.spec.maxOwned)}*`
          : `0/${String(item.spec.maxOwned)}`;
      return [
        `*${String(idx + 1)}. ${item.spec.name}* (\`${item.spec.id}\`)`,
        `  ├ Harga  : *${formatCompactRupiah(item.spec.price)}* (Min Lv.${String(item.spec.minLevel)})`,
        `  ├ Income : ${formatCompactRupiah(item.spec.incomePerHour)}/jam (${formatCompactRupiah(perDay)}/hari)`,
        `  └ Punya  : ${ownedBadge} unit`,
      ].join("\n");
    });

    await context.reply(
      [
        "╭─〔 PASAR PROPERTI 〕─╮",
        `│ Juragan   : ${tagOf(sender)}`,
        `│ Dompet    : *${formatCompactRupiah(overview.moneyBalance)}*`,
        `│ Total Aset: ${String(overview.totalOwned)} unit`,
        `│ Passive   : ${formatCompactRupiah(overview.totalHourlyIncome)}/jam (${formatCompactRupiah(dailyIncome)}/hari)`,
        `│ Siap Panen: *${formatCompactRupiah(overview.pendingHarvest)}*`,
        "╰──────────────────────╯",
        "",
        ...listLines,
        "",
        "*Perintah Cepat:*",
        "• `.beliproperti <kode> [jml|max]`",
        `• \`.jualproperti <kode> [jml|max]\` (refund ${String(PROPERTY_SELL_REFUND_PERCENT)}%)`,
        "• `.panen` (akumulasi maks 24 jam)",
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membuka daftar properti."));
  }
}

export function parsePropertyTradeQtyArg(rawArg: string | undefined): number | "max" {
  const trimmed = rawArg?.trim().toLowerCase();
  if (!trimmed) {
    return 1;
  }
  if (trimmed === "max" || trimmed === "all" || trimmed === "semua") {
    return "max";
  }
  return /^\d+$/.test(trimmed) ? Number.parseInt(trimmed, 10) : Number.NaN;
}

export async function handleBeliProperti(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const rawId = context.args[0];
  if (!rawId) {
    await context.reply(
      "Format: .beliproperti <kode> [jumlah|max]\nContoh: .beliproperti warung 5\nCek daftar kode di .properti",
    );
    return;
  }
  const qty = parsePropertyTradeQtyArg(context.args[1]);
  try {
    const sender = await resolveSender(context);
    const res = await rpgExpansionService.buyProperty(context.chatJid, sender, rawId, qty);
    const extra =
      res.autoHarvested > 0n ? `\nAuto-Panen sebelumnya: +${formatRupiah(res.autoHarvested)}` : "";
    await context.reply(
      [
        "*── [ PEMBELIAN PROPERTI ] ──*",
        `Pembeli : ${tagOf(sender)}`,
        `Aset    : ${res.spec.name} x${String(res.quantity)}`,
        `Biaya   : -${formatRupiah(res.totalMoney)}`,
        `Dimiliki: ${String(res.ownedAfter)}/${String(res.spec.maxOwned)} unit`,
        `Dompet  : ${formatRupiah(res.currentMoney)}${extra}`,
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membeli properti."));
  }
}

export async function handleJualProperti(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const rawId = context.args[0];
  if (!rawId) {
    await context.reply(
      "Format: .jualproperti <kode> [jumlah|max]\nContoh: .jualproperti warung 1",
    );
    return;
  }
  const qty = parsePropertyTradeQtyArg(context.args[1]);
  try {
    const sender = await resolveSender(context);
    const res = await rpgExpansionService.sellProperty(context.chatJid, sender, rawId, qty);
    const extra =
      res.autoHarvested > 0n
        ? `\nAuto-Panen tertagih: +${formatRupiah(res.autoHarvested)} (setelah pajak properti)`
        : "";
    await context.reply(
      [
        "*── [ PENJUALAN PROPERTI ] ──*",
        `Penjual : ${tagOf(sender)}`,
        `Aset    : ${res.spec.name} x${String(res.quantity)}`,
        `Hasil   : +${formatRupiah(res.totalMoney)} (${String(PROPERTY_SELL_REFUND_PERCENT)}%)`,
        `Sisa    : ${String(res.ownedAfter)} unit`,
        `Dompet  : ${formatRupiah(res.currentMoney)}${extra}`,
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menjual properti."));
  }
}

export async function handlePanen(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const res = await rpgExpansionService.harvestProperties(context.chatJid, sender);
    await context.reply(
      [
        "*[ PANEN SEWA PROPERTI ]*",
        `Juragan: ${tagOf(sender)}`,
        `Properti aktif: ${String(res.totalOwned)} unit (durasi ${formatRemainingDuration(res.elapsedMs)})`,
        ...(res.operationalTax > 0n
          ? [
              `Pendapatan kotor: ${formatRupiah(res.grossMoney)}`,
              `Upkeep & PBB (5%-25% per tier, ke Kas Grup): -${formatRupiah(res.operationalTax)}`,
            ]
          : []),
        `Diterima bersih: +${formatRupiah(res.harvestedMoney)}`,
        ...(res.autoWealthTaxPaid > 0n
          ? [`AutoTax: -${formatRupiah(res.autoWealthTaxPaid)} (${WEALTH_TAX_DESCRIPTION})`]
          : []),
        `Saldo dompet: ${formatRupiah(res.currentMoney)}`,
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memanen hasil properti."));
  }
}
