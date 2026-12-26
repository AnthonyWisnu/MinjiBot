import { rpgExpansionService } from "../../../services/rpg/rpgExpansion.service";
import { PROPERTY_SELL_REFUND_PERCENT } from "../../../services/rpg/rpgExpansionCatalog";
import type { CommandContext } from "../../../types/command";
import {
  formatCompactRupiah,
  formatRemainingDuration,
  formatRupiah,
} from "../../../utils/currency";
import { uiBoldField, uiDivider, uiField, uiHeader, uiQuickNav, uiUsage } from "../../../utils/mobileUi";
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
        `${String(idx + 1)}. *${item.spec.name}* (${item.spec.id})`,
        `   Harga: *${formatCompactRupiah(item.spec.price)}* (Min Lv.${String(item.spec.minLevel)}) · Punya: ${ownedBadge}`,
        `   Income: ${formatCompactRupiah(item.spec.incomePerHour)}/jam (${formatCompactRupiah(perDay)}/hari)`,
      ].join("\n");
    });

    await context.reply(
      [
        uiHeader("PASAR PROPERTI"),
        uiField("Juragan", tagOf(sender)),
        uiBoldField("Dompet", formatCompactRupiah(overview.moneyBalance)),
        uiField("Total Aset", `${String(overview.totalOwned)} unit`),
        uiField("Passive", `${formatCompactRupiah(overview.totalHourlyIncome)}/jam (${formatCompactRupiah(dailyIncome)}/hari)`),
        uiBoldField("Siap Panen", formatCompactRupiah(overview.pendingHarvest)),
        uiDivider(),
        listLines.join("\n\n"),
        uiQuickNav([
          ".beliproperti <kode> [jml|max]",
          `.jualproperti <kode> [jml|max] (${String(PROPERTY_SELL_REFUND_PERCENT)}%)`,
          ".panen",
        ]),
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membuka daftar properti."));
  }
}

export function parsePropertyTradeQtyArg(rawArg: string | undefined): number | "max" {
  const trimmed = rawArg?.trim().toLowerCase();
  if (!trimmed) return 1;
  if (trimmed === "max" || trimmed === "all" || trimmed === "semua") return "max";
  return /^\d+$/.test(trimmed) ? Number.parseInt(trimmed, 10) : Number.NaN;
}

export async function handleBeliProperti(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const rawId = context.args[0];
  if (!rawId) {
    await context.reply(
      uiUsage(
        "BELI PROPERTI",
        ".beliproperti <kode> [jumlah|max]",
        [".beliproperti warung 5"],
        "Cek daftar kode lewat *.properti*.",
      ),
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
        uiHeader("PEMBELIAN PROPERTI"),
        uiField("Pembeli", tagOf(sender)),
        uiBoldField("Aset", `${res.spec.name} x${String(res.quantity)}`),
        uiField("Biaya", `-${formatRupiah(res.totalMoney)}`),
        uiField("Dimiliki", `${String(res.ownedAfter)}/${String(res.spec.maxOwned)} unit`),
        uiField("Dompet", `${formatRupiah(res.currentMoney)}${extra}`),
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
      uiUsage("JUAL PROPERTI", ".jualproperti <kode> [jumlah|max]", [".jualproperti warung 1"]),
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
        uiHeader("PENJUALAN PROPERTI"),
        uiField("Penjual", tagOf(sender)),
        uiBoldField("Aset", `${res.spec.name} x${String(res.quantity)}`),
        uiField("Hasil", `+${formatRupiah(res.totalMoney)} (${String(PROPERTY_SELL_REFUND_PERCENT)}%)`),
        uiField("Sisa", `${String(res.ownedAfter)} unit`),
        uiField("Dompet", `${formatRupiah(res.currentMoney)}${extra}`),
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
        uiHeader("PANEN SEWA PROPERTI"),
        uiField("Juragan", tagOf(sender)),
        uiField("Properti aktif", `${String(res.totalOwned)} unit (${formatRemainingDuration(res.elapsedMs)})`),
        ...(res.operationalTax > 0n
          ? [
              uiField("Pendapatan kotor", formatRupiah(res.grossMoney)),
              uiField("Upkeep & PBB", `-${formatRupiah(res.operationalTax)} (ke Kas Grup)`),
            ]
          : []),
        uiBoldField("Diterima bersih", `+${formatRupiah(res.harvestedMoney)}`),
        ...(res.autoWealthTaxPaid > 0n
          ? [uiField("Pajak Kekayaan", `-${formatRupiah(res.autoWealthTaxPaid)} (${WEALTH_TAX_DESCRIPTION})`)]
          : []),
        uiField("Saldo dompet", formatRupiah(res.currentMoney)),
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memanen hasil properti."));
  }
}
