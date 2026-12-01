import type { JobRunResult } from "../../../services/rpg/rpgEconomy.service";
import { formatRupiah } from "../../../utils/currency";
import { uiBullet, uiHeader } from "../../../utils/mobileUi";
import { phoneTag } from "./rpgContext";

/** Memformat pesan hasil aktivitas kerja RPG. */
export function formatJobResultMessage(senderJid: string, result: JobRunResult): string {
  const title = result.isRare ? `${result.title} | RARE` : result.title;

  return [
    uiHeader(title),
    "",
    `${phoneTag(senderJid)} ${result.story}.`,
    "",
    uiBullet(`Pendapatan: +${formatRupiah(result.moneyGained)}`),
    uiBullet(`XP Didapat: +${String(result.xpGained)} XP`),
    uiBullet(`Uang Dompet: ${formatRupiah(result.currentMoney)}`),
  ].join("\n");
}
