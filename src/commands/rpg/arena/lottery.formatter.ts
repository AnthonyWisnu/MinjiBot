import {
  LOTTERY_BASE_SEED_POOL,
  LOTTERY_MAX_TICKETS_PER_USER,
  LOTTERY_TICKET_PRICE,
  type GroupLotteryState,
  type LotteryBuyResult,
  type LotteryDrawResult,
} from "../../../services/rpg/arenaGiveawayShop.service";
import { formatCompactRupiah, formatRupiah } from "../../../utils/currency";
import { tagOf } from "./arenaContext";

export function formatLotteryOverview(state: GroupLotteryState): {
  text: string;
  mentions: string[];
} {
  const uniqueBuyers = new Set(state.tickets.map((t) => t.userJid)).size;
  const ticketList =
    state.tickets.length > 0
      ? state.tickets
          .slice(0, 15)
          .map((t) => `${tagOf(t.userJid)} [*${String(t.number).padStart(2, "0")}*]`)
          .join(", ")
      : "Belum ada tiket terjual di ronde ini.";
  const mentions = Array.from(new Set(state.tickets.slice(0, 15).map((t) => t.userJid)));
  const lastInfo =
    state.lastWinningNumber !== null
      ? `Undian Terakhir: Angka *${String(state.lastWinningNumber).padStart(2, "0")}* (${state.lastOutcome ?? "-"})`
      : "Belum ada riwayat undian.";

  const text = [
    `╭─〔 LOTERE GRUP #${String(state.roundNumber)} 〕─╮`,
    `│ Jackpot : *${formatCompactRupiah(state.jackpotPool)}*`,
    `│ Tiket   : ${formatCompactRupiah(LOTTERY_TICKET_PRICE)} (maks ${String(LOTTERY_MAX_TICKETS_PER_USER)}/org)`,
    `│ Terjual : ${String(state.tickets.length)} tiket (${String(uniqueBuyers)} peserta)`,
    "╰─────────────────────╯",
    "",
    "*Daftar Tiket Ronde Ini:*",
    ticketList,
    "",
    `_${lastInfo}_`,
    "",
    "*Perintah Cepat:*",
    "• `.belitiket <00-99>` | `.undilotere`",
    "• `.jackpot` (info pool & pemenang lalu)",
    "_Tepat = 100% Jackpot | Jarak <=5 = 25% + 75% Rollover_",
  ].join("\n");

  return { text, mentions };
}

export function formatLotteryBuyMessage(sender: string, res: LotteryBuyResult): string {
  return [
    `*── [ TIKET LOTERE #${String(res.roundNumber)} ] ──*`,
    `Pembeli      : ${tagOf(sender)}`,
    `Nomor Tiket  : *[ ${String(res.number).padStart(2, "0")} ]* (${String(res.userTicketCount)}/${String(LOTTERY_MAX_TICKETS_PER_USER)})`,
    `Harga        : -${formatRupiah(res.pricePaid)}`,
    `Jackpot Pool : *${formatRupiah(res.jackpotPool)}* (${String(res.totalTickets)} tiket)`,
    `Sisa Dompet  : ${formatRupiah(res.currentMoney)}`,
  ].join("\n");
}

export function formatLotteryJackpotCaption(res: LotteryDrawResult): string {
  const numStr = String(res.winningNumber).padStart(2, "0");
  const winnerLines = res.winners.map(
    (w) =>
      `- ${tagOf(w.userJid)} [No. ${String(w.ticketNumber).padStart(2, "0")}]: *+${formatRupiah(w.payout)}* (+${String(res.xpGained ?? 60)} XP)`,
  );
  return [
    `*── [ JACKPOT LOTERE #${String(res.roundNumber)}!! ] ──*`,
    `Angka Keluar : *[ ${numStr} ]*`,
    "",
    "*PEMENANG JACKPOT UTAMA:*",
    ...winnerLines,
    "",
    `Pool Ronde Berikutnya: ${formatRupiah(res.nextJackpotPool)}`,
  ].join("\n");
}

export function formatLotteryConsolationMessage(res: LotteryDrawResult): string {
  const numStr = String(res.winningNumber).padStart(2, "0");
  const winnerLines = res.winners.map(
    (w) =>
      `- ${tagOf(w.userJid)} [No. ${String(w.ticketNumber).padStart(2, "0")}]: *+${formatRupiah(w.payout)}* (+${String(res.xpGained ?? 24)} XP)`,
  );
  return [
    `*── [ HASIL LOTERE #${String(res.roundNumber)} ] ──*`,
    `Angka Keluar : *[ ${numStr} ]*`,
    "Belum ada yang tepat, tapi ada tiket terdekat (jarak <= 5)!",
    "",
    "*Pemenang Hiburan (25% Pool):*",
    ...winnerLines,
    "",
    `Rollover Ronde #${String(res.roundNumber + 1)}: *${formatRupiah(res.nextJackpotPool)}*`,
  ].join("\n");
}

export function formatLotteryRolloverMessage(res: LotteryDrawResult): string {
  const numStr = String(res.winningNumber).padStart(2, "0");
  return [
    `*── [ HASIL LOTERE #${String(res.roundNumber)} ] ──*`,
    `Angka Keluar : *[ ${numStr} ]*`,
    "Tidak ada tiket tepat maupun mendekati (<= 5)!",
    "",
    `100% Pool Rollover ke Ronde #${String(res.roundNumber + 1)}: *${formatRupiah(res.nextJackpotPool)}*`,
    "Beli tiket lagi dengan *.belitiket <00-99>*!",
  ].join("\n");
}

export function formatJackpotOverviewMessage(state: GroupLotteryState): string {
  const lastWinnersText =
    state.lastWinners.length > 0
      ? `${state.lastWinners.map((j) => tagOf(j)).join(", ")} (${formatCompactRupiah(state.lastPayoutEach)})`
      : "Belum ada pemenang";

  return [
    "╭─〔 POOL JACKPOT GRUP 〕─╮",
    `│ Ronde   : #${String(state.roundNumber)}`,
    `│ Jackpot : *${formatCompactRupiah(state.jackpotPool)}*`,
    `│ Seed    : ${formatCompactRupiah(LOTTERY_BASE_SEED_POOL)} (+ rollover)`,
    `│ Terjual : ${String(state.tickets.length)} tiket`,
    "╰────────────────────────╯",
    "",
    `*Pemenang Lalu:* ${lastWinnersText}`,
    "",
    "*Perintah Cepat:*",
    "• `.belitiket <00-99>` | `.lotere`",
  ].join("\n");
}
