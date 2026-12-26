import { rpgExpansionService } from "../../../services/rpg/rpgExpansion.service";
import type { CommandContext } from "../../../types/command";
import { formatRupiah } from "../../../utils/currency";
import { uiBoldField, uiField, uiHeader } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { WEALTH_TAX_DESCRIPTION } from "../../formatters/wealthTax.formatter";
import { ensureActiveGroup, resolveSender, tagOf } from "./expansionContext";

export async function handleGaji(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const res = await rpgExpansionService.claimSalary(context.chatJid, sender);
    await context.reply(
      [
        uiHeader("GAJI HARIAN RANK"),
        uiField("Penerima", tagOf(sender)),
        uiBoldField("Tier", res.rank),
        uiField("Uang", `+${formatRupiah(res.money)}`),
        uiField("Bonus Limit", `+${String(res.limit)}`),
        uiField("XP", `+${String(res.xp)}`),
        ...(res.autoWealthTaxPaid > 0n
          ? [uiField("Pajak Kekayaan", `-${formatRupiah(res.autoWealthTaxPaid)} (${WEALTH_TAX_DESCRIPTION})`)]
          : []),
        "",
        uiField("Dompet", formatRupiah(res.currentMoney)),
        uiField("Total Limit", String(res.currentLimit)),
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengambil gaji harian."));
  }
}
