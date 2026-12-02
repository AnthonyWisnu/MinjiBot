import { AppUserError } from "../../../errors/appUserError";
import { formatRupiah } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { SESSION_TTL_MS, MAX_ACTIVE_TABLES } from "./casino.constants";
import type { HiLowSession } from "./casino.types";
import { computeHiLowProfitPercent } from "./casinoRules";
import { Blackjack } from "./blackjack";

export abstract class HiLow extends Blackjack {
  getHiLowSession(groupJid: string, userJid: string, nowMs = Date.now()): HiLowSession | null {
    this.sweep(nowMs);
    return this.hilowSessions.get(`${groupJid}::${normalizeUserJid(userJid)}`) ?? null;
  }

  setHiLowMessageId(groupJid: string, userJid: string, messageId: string): void {
    const s = this.hilowSessions.get(`${groupJid}::${normalizeUserJid(userJid)}`);
    if (s) s.messageId = messageId;
  }

  async startHiLow(
    groupJid: string,
    userJid: string,
    bet: bigint,
    nowMs = Date.now(),
  ): Promise<{ session: HiLowSession; text: string }> {
    const normUser = normalizeUserJid(userJid);
    const key = `${groupJid}::${normUser}`;
    return this.sessionMutex.run(`hilow:${key}`, async () => {
      await this.sweepAndRefund(nowMs);
      this.validateBet(bet);
      if (this.hilowSessions.has(key)) {
        throw new AppUserError(
          "Kamu masih punya meja Hi-Low aktif! Reply *tinggi*/*rendah*, atau ketik *.hilow batal* (kembali 50% taruhan).",
        );
      }

      await this.escrowBet({
        groupJid,
        userJid: normUser,
        bet,
        note: "hilow_bet_lock",
        nowMs,
      });

      if (this.hilowSessions.size >= MAX_ACTIVE_TABLES) {
        const oldest = this.hilowSessions.keys().next().value;
        if (oldest) {
          const evicted = this.hilowSessions.get(oldest);
          this.hilowSessions.delete(oldest);
          if (evicted) {
            this.enqueueEscrowRefund(evicted.groupJid, evicted.userJid, evicted.bet, "hilow_capacity_refund");
          }
        }
      }

      const firstCard = this.drawCard();
      const session: HiLowSession = {
        groupJid,
        userJid: normUser,
        bet,
        firstCard,
        expiresAt: nowMs + SESSION_TTL_MS,
      };
      this.hilowSessions.set(key, session);

      const highOdds = computeHiLowProfitPercent(firstCard.value, "tinggi");
      const lowOdds = computeHiLowProfitPercent(firstCard.value, "rendah");
      const highLabel = highOdds.winCount > 0 ? `+${String(highOdds.profitPercent)}%` : "Tidak tersedia";
      const lowLabel = lowOdds.winCount > 0 ? `+${String(lowOdds.profitPercent)}%` : "Tidak tersedia";

      return {
        session,
        text: [
          "*TEBAK KARTU HI-LOW*",
          `Taruhan: ${formatRupiah(bet)} (dikunci)`,
          `Kartu Pertama: *[${firstCard.rank}${firstCard.suit}]* (Nilai ${String(firstCard.value)})`,
          `Payout Menang: Tinggi *${highLabel}* | Rendah *${lowLabel}* _(seri = bandar menang)_`,
          "",
          "Kartu berikutnya lebih *tinggi* atau *rendah*?",
          "_Reply *tinggi* / *rendah* dalam 5 menit (atau *.hilow batal* = kembali 50%)._",
        ].join("\n"),
      };
    });
  }

  async resolveHiLow(
    groupJid: string,
    userJid: string,
    guess: "tinggi" | "rendah",
    nowMs = Date.now(),
  ): Promise<string> {
    const normUser = normalizeUserJid(userJid);
    const key = `${groupJid}::${normUser}`;
    return this.sessionMutex.run(`hilow:${key}`, async () => {
      await this.sweepAndRefund(nowMs);
      const session = this.hilowSessions.get(key);
      if (!session) {
        throw new AppUserError("Tidak ada sesi Hi-Low aktif. Mulai dengan *.hilow <taruhan>*.");
      }

      const odds = computeHiLowProfitPercent(session.firstCard.value, guess);
      if (odds.winCount <= 0) {
        throw new AppUserError(
          `Nilai kartu [${session.firstCard.rank}${session.firstCard.suit}] sudah di ujung batas! Pilih *${guess === "tinggi" ? "rendah" : "tinggi"}*.`,
        );
      }

      const nextCard = this.drawCard();
      const isSameRank = nextCard.value === session.firstCard.value;
      const isWin =
        guess === "tinggi"
          ? nextCard.value > session.firstCard.value
          : nextCard.value < session.firstCard.value;

      const netProfit = isWin ? (session.bet * BigInt(odds.profitPercent)) / 100n : 0n;
      const payout = isWin ? session.bet + netProfit : 0n;
      this.hilowSessions.delete(key);
      const { newBalance, xpCredited } = await this.settleEscrowedBet({
        groupJid,
        userJid: normUser,
        principal: session.bet,
        netDelta: isWin ? netProfit : -session.bet,
        xp: isWin ? 50 : 15,
        note: isWin ? "hilow_win" : "hilow_lose",
        nowMs,
      });

      return [
        isWin ? "*HI-LOW: MENANG*" : "*HI-LOW: KALAH*",
        `Kartu 1: [${session.firstCard.rank}${session.firstCard.suit}] -> Kartu 2: *[${nextCard.rank}${nextCard.suit}]*`,
        `Tebakan: ${guess.toUpperCase()} (${isSameRank ? "Nilai sama = Bandar Menang" : `Profit +${String(odds.profitPercent)}%`})`,
        isWin
          ? `Hadiah: *+${formatRupiah(netProfit)}* bersih (Total cair ${formatRupiah(payout)}, +${String(xpCredited)} XP)`
          : `Kalah: *-${formatRupiah(session.bet)}* (+${String(xpCredited)} XP)`,
        `Dompet: ${formatRupiah(newBalance)}`,
      ].join("\n");
    });
  }

  async cancelHiLow(groupJid: string, userJid: string, nowMs = Date.now()): Promise<string> {
    const normUser = normalizeUserJid(userJid);
    const key = `${groupJid}::${normUser}`;
    return this.sessionMutex.run(`hilow:${key}`, async () => {
      await this.sweepAndRefund(nowMs);
      const session = this.hilowSessions.get(key);
      if (!session) {
        throw new AppUserError("Tidak ada meja Hi-Low aktif untuk dibatalkan.");
      }

      const refund = session.bet / 2n;
      const forfeit = session.bet - refund;
      this.hilowSessions.delete(key);
      const newBalance = await this.refundEscrowedBet(groupJid, normUser, refund, "hilow_cancel_refund");

      return [
        "*HI-LOW DIBATALKAN*",
        `Dikembalikan: +${formatRupiah(refund)} (Hangus 50%: -${formatRupiah(forfeit)})`,
        `Dompet: ${formatRupiah(newBalance)}`,
      ].join("\n");
    });
  }
}
