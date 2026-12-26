import { AppUserError } from "../../../errors/appUserError";
import { formatRupiah } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { uiBoldField, uiField, uiHeader } from "../../../utils/mobileUi";
import { SESSION_TTL_MS, MAX_ACTIVE_TABLES } from "./casino.constants";
import type { BlackjackSession } from "./casino.types";
import { computeBlackjackTotal, formatCard, formatHand } from "./casinoRules";
import { CasinoSettlement } from "./casinoSettlement";

export abstract class Blackjack extends CasinoSettlement {
  getBlackjackSession(groupJid: string, userJid: string, nowMs = Date.now()): BlackjackSession | null {
    this.sweep(nowMs);
    return this.bjSessions.get(`${groupJid}::${normalizeUserJid(userJid)}`) ?? null;
  }

  setBlackjackMessageId(groupJid: string, userJid: string, messageId: string): void {
    const s = this.bjSessions.get(`${groupJid}::${normalizeUserJid(userJid)}`);
    if (s) s.messageId = messageId;
  }

  async startBlackjack(
    groupJid: string,
    userJid: string,
    bet: bigint,
    nowMs = Date.now(),
  ): Promise<{ finished: boolean; session: BlackjackSession; text: string }> {
    const normUser = normalizeUserJid(userJid);
    const key = `${groupJid}::${normUser}`;
    return this.sessionMutex.run(`bj:${key}`, async () => {
      await this.sweepAndRefund(nowMs);
      this.validateBet(bet);
      if (this.bjSessions.has(key)) {
        throw new AppUserError("Kamu masih punya meja Blackjack aktif! Reply *hit* atau *stand*.");
      }

      await this.escrowBet({
        groupJid,
        userJid: normUser,
        bet,
        note: "blackjack_bet_lock",
        nowMs,
      });

      const session: BlackjackSession = {
        groupJid,
        userJid: normUser,
        bet,
        playerHand: [this.drawCard(), this.drawCard()],
        dealerHand: [this.drawCard(), this.drawCard()],
        expiresAt: nowMs + SESSION_TTL_MS,
      };

      const pTotal = computeBlackjackTotal(session.playerHand);
      if (pTotal === 21) {
        const dTotal = computeBlackjackTotal(session.dealerHand);
        const isPush = dTotal === 21;
        const netDelta = isPush ? 0n : (bet * 120n) / 100n;
        const { newBalance, xpCredited } = await this.settleEscrowedBet({
          groupJid,
          userJid: normUser,
          principal: bet,
          netDelta,
          xp: isPush ? 30 : 90,
          note: isPush ? "blackjack_natural_push" : "blackjack_natural",
          nowMs,
        });
        return {
          finished: true,
          session,
          text: [
            uiHeader(isPush ? "BLACKJACK NATURAL: SERI" : "BLACKJACK NATURAL 21"),
            uiField("Kartumu", `${formatHand(session.playerHand)} (21)`),
            uiField("Bandar", `${formatHand(session.dealerHand)} (${String(dTotal)})`),
            isPush
              ? uiField("Hasil", `Seri 21, taruhan dikembalikan utuh (+${String(xpCredited)} XP)`)
              : uiBoldField("Menang", `+${formatRupiah(netDelta)} (+${String(xpCredited)} XP)`),
            uiField("Dompet", formatRupiah(newBalance)),
          ].join("\n"),
        };
      }

      if (this.bjSessions.size >= MAX_ACTIVE_TABLES) {
        const oldest = this.bjSessions.keys().next().value;
        if (oldest) {
          const evicted = this.bjSessions.get(oldest);
          this.bjSessions.delete(oldest);
          if (evicted) {
            this.enqueueEscrowRefund(evicted.groupJid, evicted.userJid, evicted.bet, "blackjack_capacity_refund");
          }
        }
      }

      this.bjSessions.set(key, session);
      const dealerUp = session.dealerHand[0];
      return {
        finished: false,
        session,
        text: [
          uiHeader("BLACKJACK 21"),
          uiBoldField("Taruhan", formatRupiah(bet)),
          uiField("Kartumu", `${formatHand(session.playerHand)} (*${String(pTotal)}*)`),
          uiField("Bandar", `${dealerUp ? formatCard(dealerUp) : "[?]"} [??]`),
          "",
          "Reply pesan ini: *hit* (tambah kartu), *stand* (berhenti), atau *double* (gandakan taruhan).",
        ].join("\n"),
      };
    });
  }

  async actionBlackjack(
    groupJid: string,
    userJid: string,
    action: "hit" | "stand" | "double",
    nowMs = Date.now(),
  ): Promise<{ finished: boolean; text: string }> {
    const normUser = normalizeUserJid(userJid);
    const key = `${groupJid}::${normUser}`;
    return this.sessionMutex.run(`bj:${key}`, async () => {
      await this.sweepAndRefund(nowMs);
      const session = this.bjSessions.get(key);
      if (!session) {
        throw new AppUserError("Kamu tidak punya meja Blackjack aktif. Mulai dengan *.blackjack <taruhan>*.");
      }

      if (action === "double") {
        if (session.playerHand.length !== 2) {
          throw new AppUserError("Double Down hanya bisa dilakukan di giliran awal (2 kartu pertama).");
        }
        const extraBet = session.bet;
        const doubled = extraBet * 2n;
        await this.escrowBet({
          groupJid,
          userJid: normUser,
          bet: extraBet,
          totalBetCapCheck: doubled,
          checkCooldown: false,
          note: "blackjack_double_lock",
          nowMs,
        });
        session.bet = doubled;
        session.playerHand.push(this.drawCard());
      } else if (action === "hit") {
        session.playerHand.push(this.drawCard());
      }

      const pTotal = computeBlackjackTotal(session.playerHand);
      if (pTotal > 21) {
        this.bjSessions.delete(key);
        const { newBalance } = await this.settleEscrowedBet({
          groupJid,
          userJid: normUser,
          principal: session.bet,
          netDelta: -session.bet,
          xp: 15,
          note: "blackjack_bust",
          nowMs,
        });
        return {
          finished: true,
          text: [
            uiHeader("BLACKJACK: BUST"),
            uiField("Kartumu", `${formatHand(session.playerHand)} (*${String(pTotal)}* > 21)`),
            uiBoldField("Kalah", `-${formatRupiah(session.bet)}`),
            uiField("Dompet", formatRupiah(newBalance)),
          ].join("\n"),
        };
      }

      if (action === "hit" && pTotal < 21) {
        session.expiresAt = nowMs + SESSION_TTL_MS;
        const dealerUp = session.dealerHand[0];
        return {
          finished: false,
          text: [
            uiHeader("BLACKJACK 21"),
            uiField("Kartumu", `${formatHand(session.playerHand)} (*${String(pTotal)}*)`),
            uiField("Bandar", `${dealerUp ? formatCard(dealerUp) : "[?]"} [??]`),
            "",
            "Reply *hit* atau *stand*.",
          ].join("\n"),
        };
      }

      while (computeBlackjackTotal(session.dealerHand) < 17) {
        session.dealerHand.push(this.drawCard());
      }

      const dTotal = computeBlackjackTotal(session.dealerHand);
      let outcome: "win" | "lose" | "push";
      if (dTotal > 21 || pTotal > dTotal) {
        outcome = "win";
      } else if (pTotal < dTotal) {
        outcome = "lose";
      } else {
        outcome = "push";
      }

      const netDelta = outcome === "win" ? (session.bet * 95n) / 100n : outcome === "lose" ? -session.bet : 0n;
      const xp = outcome === "win" ? 65 : 20;
      this.bjSessions.delete(key);
      const { newBalance, xpCredited } = await this.settleEscrowedBet({
        groupJid,
        userJid: normUser,
        principal: session.bet,
        netDelta,
        xp,
        note: `blackjack_${outcome}`,
        nowMs,
      });

      const headline =
        outcome === "win"
          ? uiHeader("BLACKJACK: MENANG")
          : outcome === "lose"
            ? uiHeader("BLACKJACK: KALAH")
            : uiHeader("BLACKJACK: SERI");
      const resultLine =
        outcome === "win"
          ? uiBoldField("Menang", `+${formatRupiah(netDelta)} (+${String(xpCredited)} XP)`)
          : outcome === "lose"
            ? uiBoldField("Kalah", `-${formatRupiah(session.bet)}`)
            : uiField("Hasil", "Taruhan dikembalikan utuh.");

      return {
        finished: true,
        text: [
          headline,
          uiField("Kartumu", `${formatHand(session.playerHand)} (*${String(pTotal)}*)`),
          uiField("Bandar", `${formatHand(session.dealerHand)} (*${String(dTotal)}*)`),
          resultLine,
          uiField("Dompet", formatRupiah(newBalance)),
        ].join("\n"),
      };
    });
  }
}
