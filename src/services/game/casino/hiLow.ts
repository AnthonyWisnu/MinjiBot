import { AppUserError } from "../../../errors/appUserError";
import { formatRupiah } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { uiBoldField, uiField, uiHeader } from "../../../utils/mobileUi";
import { SESSION_TTL_MS, MAX_ACTIVE_TABLES } from "./casino.constants";
import type { HiLowSession } from "./casino.types";
import { computeHiLowProfitPercent, formatCard, getHiLowCardRankValue } from "./casinoRules";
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

      const firstRankVal = getHiLowCardRankValue(firstCard.rank, firstCard.value);
      const highOdds = computeHiLowProfitPercent(firstRankVal, "tinggi");
      const lowOdds = computeHiLowProfitPercent(firstRankVal, "rendah");
      const highLabel = highOdds.winCount > 0 ? `+${String(highOdds.profitPercent)}%` : "Tidak tersedia";
      const lowLabel = lowOdds.winCount > 0 ? `+${String(lowOdds.profitPercent)}%` : "Tidak tersedia";

      return {
        session,
        text: [
          uiHeader("TEBAK KARTU HI-LOW"),
          uiBoldField("Taruhan", formatRupiah(bet)),
          uiBoldField("Kartu Pertama", formatCard(firstCard)),
          uiField("Urutan", "2 < ... < 10 < J < Q < K < A"),
          uiField("Hadiah Menang", `Tinggi *${highLabel}* · Rendah *${lowLabel}*`),
          "_Nilai kartu sama = bandar menang._",
          "",
          "Kartu berikutnya lebih *tinggi* atau *rendah*?",
          "_Reply *tinggi* atau *rendah* dalam 5 menit (atau *.hilow batal* = kembali 50%)._",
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

      const firstRankVal = getHiLowCardRankValue(session.firstCard.rank, session.firstCard.value);
      const odds = computeHiLowProfitPercent(firstRankVal, guess);
      if (odds.winCount <= 0) {
        throw new AppUserError(
          `Nilai kartu ${formatCard(session.firstCard)} sudah di ujung batas! Pilih *${guess === "tinggi" ? "rendah" : "tinggi"}*.`,
        );
      }

      const nextCard = this.drawCard();
      const nextRankVal = getHiLowCardRankValue(nextCard.rank, nextCard.value);
      const isSameRank = nextRankVal === firstRankVal;
      const isWin =
        guess === "tinggi" ? nextRankVal > firstRankVal : nextRankVal < firstRankVal;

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
        uiHeader(isWin ? "HI-LOW: MENANG" : "HI-LOW: KALAH"),
        uiField("Kartu", `${formatCard(session.firstCard)} -> *${formatCard(nextCard)}*`),
        uiField(
          "Tebakanmu",
          `${guess.toUpperCase()} (${isSameRank ? "Nilai sama = Bandar menang" : `Untung +${String(odds.profitPercent)}%`})`,
        ),
        isWin
          ? uiBoldField("Hadiah", `+${formatRupiah(netProfit)} (Total cair ${formatRupiah(payout)}, +${String(xpCredited)} XP)`)
          : uiBoldField("Kalah", `-${formatRupiah(session.bet)} (+${String(xpCredited)} XP)`),
        uiField("Dompet", formatRupiah(newBalance)),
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
        uiHeader("HI-LOW DIBATALKAN"),
        uiField("Dikembalikan", `+${formatRupiah(refund)} (Hangus 50%: -${formatRupiah(forfeit)})`),
        uiField("Dompet", formatRupiah(newBalance)),
      ].join("\n");
    });
  }
}
