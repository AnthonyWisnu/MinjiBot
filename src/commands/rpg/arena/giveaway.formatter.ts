import type {
  ActiveDanaKaget,
  ActivePoinKaget,
  DanaKagetClaimResult,
  PoinKagetClaimResult,
  TraktirResult,
} from "../../../services/rpg/arenaGiveawayShop.service";
import { formatCompactRupiah, formatRupiah } from "../../../utils/currency";
import { uiBoldField, uiField, uiHeader, uiQuickNav } from "../../../utils/mobileUi";
import { tagOf } from "./arenaContext";

export function formatDanaKagetCaption(sender: string, drop: ActiveDanaKaget): string {
  return [
    uiHeader("DANA KAGET SULTAN"),
    uiField("Donatur", tagOf(sender)),
    uiBoldField("Total", formatRupiah(drop.totalAmount)),
    uiBoldField("Kuota", `${String(drop.totalQuota)} orang (nominal acak)`),
    uiField("Masa", "30 menit"),
    "",
    uiQuickNav([".ambilkaget"]),
  ].join("\n");
}

export function formatDanaKagetClaimMessage(sender: string, res: DanaKagetClaimResult): string {
  const tail = res.finished
    ? "Dana Kaget telah *HABIS TERBAGI*. Terima kasih untuk donaturnya."
    : `Sisa Kuota: *${String(res.remainingQuota)}/${String(res.totalQuota)}* (Sisa ${formatCompactRupiah(res.remainingAmount)})`;

  return [
    uiHeader("KLAIM DANA KAGET"),
    `${tagOf(sender)} merebut amplop dari ${tagOf(res.creatorJid)}.`,
    uiBoldField("Diterima", `+${formatRupiah(res.amountWon)} (+${String(res.xpGained)} XP)`),
    uiField("Dompet", formatRupiah(res.currentMoney)),
    tail,
  ].join("\n");
}

export function formatPoinKagetCaption(sender: string, drop: ActivePoinKaget): string {
  return [
    uiHeader("POIN KAGET GRUP"),
    uiField("Donatur", tagOf(sender)),
    uiBoldField("Total", `${drop.totalPoints.toLocaleString("id-ID")} Poin`),
    uiBoldField("Kuota", `${String(drop.totalQuota)} orang`),
    uiField("Masa", "30 menit"),
    "",
    uiQuickNav([".ambilpoin"]),
  ].join("\n");
}

export function formatPoinKagetClaimMessage(sender: string, res: PoinKagetClaimResult): string {
  const tail = res.finished
    ? "Poin Kaget sudah *HABIS TERBAGI*."
    : `Sisa Kuota: *${String(res.remainingQuota)}/${String(res.totalQuota)}* (Sisa ${res.remainingPoints.toLocaleString("id-ID")} Poin)`;

  return [
    uiHeader("KLAIM POIN KAGET"),
    `${tagOf(sender)} kebagian poin dari ${tagOf(res.creatorJid)}.`,
    uiBoldField("Diterima", `+${res.pointsWon.toLocaleString("id-ID")} Poin (+${String(res.xpGained)} XP)`),
    uiField("Saldo Poin", `${res.currentPoints.toLocaleString("id-ID")} Poin`),
    tail,
  ].join("\n");
}

export function formatTraktirCaption(sender: string, res: TraktirResult): string {
  const recipientTags = res.recipients.map((j) => tagOf(j)).join(", ");
  return [
    uiHeader("TRAKTIRAN SULTAN"),
    uiField("Traktir oleh", `${tagOf(sender)} (+${String(res.xpGained)} XP)`),
    uiField("Total Keluar", formatRupiah(res.totalSpent)),
    uiBoldField("Per Member", `+${formatRupiah(res.shareEach)} (${String(res.recipients.length)} orang)`),
    uiField("Penerima", recipientTags),
    uiField("Sisa Dompet", formatRupiah(res.currentMoney)),
  ].join("\n");
}
