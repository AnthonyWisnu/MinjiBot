import type { JobRunResult } from "../../../services/rpg/rpgEconomy.service";
import { formatRupiah } from "../../../utils/currency";
import { phoneTag } from "./rpgContext";

/** Memformat pesan hasil aktivitas kerja RPG. */
export function formatJobResultMessage(senderJid: string, result: JobRunResult): string {
  const header = result.isRare
    ? `*─── [ ${result.title} • RARE! ] ───*`
    : `*─── [ ${result.title} ] ───*`;

  return [
    header,
    "",
    `${phoneTag(senderJid)} ${result.story}.`,
    "",
    `• Pendapatan  : +${formatRupiah(result.moneyGained)}`,
    `• XP Didapat  : +${String(result.xpGained)} XP`,
    `• Uang Dompet : ${formatRupiah(result.currentMoney)}`,
  ].join("\n");
}
