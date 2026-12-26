import {
  LOTTERY_BASE_SEED_POOL,
  LOTTERY_MAX_TICKETS_PER_USER,
  LOTTERY_TICKET_PRICE,
  type GroupLotteryState,
  type LotteryBuyResult,
  type LotteryDrawResult,
} from "../../../services/rpg/arenaGiveawayShop.service";
import { formatCompactRupiah, formatRupiah } from "../../../utils/currency";
import { uiBoldField, uiBullet, uiField, uiHeader, uiQuickNav, uiSection } from "../../../utils/mobileUi";
import { tagOf } from "./arenaContext";

function formatLotteryOutcomeLabel(outcome: string | null | undefined): string {
  if (outcome === "jackpot") return "Jackpot Utama";
  if (outcome === "consolation") return "Hadiah Hiburan";
  if (outcome === "rollover") return "Diakumulasi ke Ronde Berikutnya";
  return "-";
}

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
      ? `Undian Terakhir: Angka *${String(state.lastWinningNumber).padStart(2, "0")}* (${formatLotteryOutcomeLabel(state.lastOutcome)})`
      : "Belum ada riwayat undian.";

  const text = [
    uiHeader(`LOTERE GRUP #${String(state.roundNumber)}`),
    uiBoldField("Jackpot", formatCompactRupiah(state.jackpotPool)),
    uiField("Tiket", `${formatCompactRupiah(LOTTERY_TICKET_PRICE)} (maks ${String(LOTTERY_MAX_TICKETS_PER_USER)}/org)`),
    uiField("Terjual", `${String(state.tickets.length)} tiket (${String(uniqueBuyers)} peserta)`),
    "",
    uiSection("Daftar Tiket Ronde Ini"),
    ticketList,
    "",
    `_${lastInfo}_`,
    "",
    uiQuickNav([".belitiket <00-99>", ".undilotere", ".jackpot"]),
    "_Tepat = 100% Jackpot · Selisih 1-2 angka = 25% Hiburan + 75% Akumulasi (min 5 peserta)_",
  ].join("\n");

  return { text, mentions };
}

export function formatLotteryBuyMessage(sender: string, res: LotteryBuyResult): string {
  return [
    uiHeader(`TIKET LOTERE #${String(res.roundNumber)}`),
    uiField("Pembeli", tagOf(sender)),
    uiBoldField("Nomor Tiket", `[ ${String(res.number).padStart(2, "0")} ] (${String(res.userTicketCount)}/${String(LOTTERY_MAX_TICKETS_PER_USER)})`),
    uiField("Harga", `-${formatRupiah(res.pricePaid)}`),
    uiBoldField("Total Jackpot", `${formatRupiah(res.jackpotPool)} (${String(res.totalTickets)} tiket)`),
    uiField("Sisa Dompet", formatRupiah(res.currentMoney)),
  ].join("\n");
}

export function formatLotteryJackpotCaption(res: LotteryDrawResult): string {
  const numStr = String(res.winningNumber).padStart(2, "0");
  const winnerLines = res.winners.map((w) =>
    uiBullet(`${tagOf(w.userJid)} [No. ${String(w.ticketNumber).padStart(2, "0")}]: *+${formatRupiah(w.payout)}* (+${String(res.xpGained ?? 60)} XP)`),
  );
  return [
    uiHeader(`JACKPOT LOTERE #${String(res.roundNumber)}`),
    uiBoldField("Angka Keluar", `[ ${numStr} ]`),
    "",
    uiSection("PEMENANG JACKPOT UTAMA"),
    ...winnerLines,
    "",
    uiField("Jackpot Ronde Berikutnya", formatRupiah(res.nextJackpotPool)),
  ].join("\n");
}

export function formatLotteryConsolationMessage(res: LotteryDrawResult): string {
  const numStr = String(res.winningNumber).padStart(2, "0");
  const winnerLines = res.winners.map((w) =>
    uiBullet(`${tagOf(w.userJid)} [No. ${String(w.ticketNumber).padStart(2, "0")}]: *+${formatRupiah(w.payout)}* (+${String(res.xpGained ?? 24)} XP)`),
  );
  return [
    uiHeader(`HASIL LOTERE #${String(res.roundNumber)}`),
    uiBoldField("Angka Keluar", `[ ${numStr} ]`),
    "Belum ada yang tepat, tapi ada tiket terdekat (selisih 1-2 angka).",
    "",
    uiSection("Pemenang Hiburan (25% Jackpot)"),
    ...winnerLines,
    "",
    uiBoldField(`Akumulasi Ronde #${String(res.roundNumber + 1)}`, formatRupiah(res.nextJackpotPool)),
  ].join("\n");
}

export function formatLotteryRolloverMessage(res: LotteryDrawResult): string {
  const numStr = String(res.winningNumber).padStart(2, "0");
  return [
    uiHeader(`HASIL LOTERE #${String(res.roundNumber)}`),
    uiBoldField("Angka Keluar", `[ ${numStr} ]`),
    "Belum ada tiket yang tepat maupun mendekati (selisih 1-2 angka).",
    "",
    uiBoldField(`Akumulasi ke Ronde #${String(res.roundNumber + 1)}`, formatRupiah(res.nextJackpotPool)),
    uiQuickNav([".belitiket <00-99>"]),
  ].join("\n");
}

export function formatJackpotOverviewMessage(state: GroupLotteryState): string {
  const lastWinnersText =
    state.lastWinners.length > 0
      ? `${state.lastWinners.map((j) => tagOf(j)).join(", ")} (${formatCompactRupiah(state.lastPayoutEach)})`
      : "Belum ada pemenang";

  return [
    uiHeader("TOTAL JACKPOT GRUP"),
    uiField("Ronde", `#${String(state.roundNumber)}`),
    uiBoldField("Jackpot", formatCompactRupiah(state.jackpotPool)),
    uiField("Modal Awal", `${formatCompactRupiah(LOTTERY_BASE_SEED_POOL)} (+ akumulasi)`),
    uiField("Terjual", `${String(state.tickets.length)} tiket`),
    "",
    uiField("Pemenang Lalu", lastWinnersText),
    "",
    uiQuickNav([".belitiket <00-99>", ".lotere"]),
  ].join("\n");
}
