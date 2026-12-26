import { AppUserError } from "../../../errors/appUserError";
import { formatRupiah } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { uiBoldField, uiField, uiHeader } from "../../../utils/mobileUi";
import { SESSION_TTL_MS } from "./casino.constants";
import type { SuitChallenge, SuitChoice } from "./casino.types";
import { evaluateSuitWinner } from "./casinoRules";
import {
  escrowSuitChallenger,
  escrowSuitOpponent,
  settleSuitDraw,
  settleSuitWin,
} from "./suitSettlement.helper";
import { TableGames } from "./tableGames";

export abstract class Suit extends TableGames {
  async playSuitVsBot(
    groupJid: string,
    userJid: string,
    choice: SuitChoice,
    bet: bigint,
  ): Promise<string> {
    this.validateBet(bet);
    const opts: readonly SuitChoice[] = ["batu", "gunting", "kertas"];
    const botChoice = opts[this.random.intBetween(0, 2)] ?? "batu";
    const verdict = evaluateSuitWinner(choice, botChoice);
    const netDelta = verdict === "a" ? bet : verdict === "b" ? -bet : 0n;

    const { newBalance, xpCredited, deltaApplied } = await this.settleMoneyDelta({
      groupJid,
      userJid,
      bet,
      netDelta,
      xp: verdict === "a" ? 45 : 15,
      note: "suit_vs_bot",
    });

    return [
      uiHeader("SUIT VS MINJI"),
      uiField("Kamu", `*${choice.toUpperCase()}* · Minji: *${botChoice.toUpperCase()}*`),
      verdict === "a"
        ? uiBoldField("Menang", `+${formatRupiah(deltaApplied)} (potongan meja 10%, +${String(xpCredited)} XP)`)
        : verdict === "b"
          ? uiBoldField("Kalah", `-${formatRupiah(bet)}`)
          : uiField("Seri", `Taruhan kembali dikurangi biaya meja 5% (-${formatRupiah(-deltaApplied)})`),
      uiField("Dompet", formatRupiah(newBalance)),
    ].join("\n");
  }

  async createSuitPvp(
    groupJid: string,
    challengerJid: string,
    opponentJid: string,
    bet: bigint,
    nowMs = Date.now(),
  ): Promise<SuitChallenge> {
    return this.sessionMutex.run(`suit:${groupJid}`, async () => {
      await this.sweepAndRefund(nowMs);
      this.validateBet(bet);
      const normA = normalizeUserJid(challengerJid);
      const normB = normalizeUserJid(opponentJid);
      if (normA === normB) {
        throw new AppUserError(
          "Tidak bisa suit melawan diri sendiri! Untuk lawan bot: *.suit batu 25rb*.",
        );
      }
      const existing = this.suitChallenges.get(groupJid);
      if (existing && existing.expiresAt > nowMs) {
        throw new AppUserError("Masih ada tantangan Suit PvP aktif di grup ini! Selesaikan dulu.");
      }

      const deps = { db: this.db, profileRepo: this.profileRepo, txRepo: this.txRepo };
      await escrowSuitChallenger(deps, {
        groupJid,
        challengerJid: normA,
        opponentJid: normB,
        bet,
        nowMs,
      });

      const challenge: SuitChallenge = {
        groupJid,
        challengerJid: normA,
        opponentJid: normB,
        bet,
        choices: new Map(),
        challengerEscrowed: true,
        opponentEscrowed: false,
        expiresAt: nowMs + SESSION_TTL_MS,
      };
      this.suitChallenges.set(groupJid, challenge);
      return challenge;
    });
  }

  async submitSuitPvpChoice(
    candidateJids: readonly string[],
    choice: SuitChoice,
    nowMs = Date.now(),
  ): Promise<{
    dmReply: string;
    groupBroadcast: { groupJid: string; text: string; mentions: string[] } | null;
  }> {
    await this.sweepAndRefund(nowMs);
    const normSet = new Set(candidateJids.map((j) => normalizeUserJid(j)).filter(Boolean));
    let matchedGroupJid: string | null = null;
    for (const ch of this.suitChallenges.values()) {
      if (normSet.has(ch.challengerJid) || normSet.has(ch.opponentJid)) {
        matchedGroupJid = ch.groupJid;
        break;
      }
    }
    if (!matchedGroupJid) {
      throw new AppUserError("Kamu tidak sedang punya tantangan Suit PvP aktif.");
    }

    return this.sessionMutex.run(`suit:${matchedGroupJid}`, async () => {
      await this.sweepAndRefund(nowMs);
      const challenge = this.suitChallenges.get(matchedGroupJid);
      if (!challenge) {
        throw new AppUserError("Tantangan Suit PvP sudah berakhir atau selesai.");
      }
      const playerJid = normSet.has(challenge.challengerJid)
        ? challenge.challengerJid
        : normSet.has(challenge.opponentJid)
          ? challenge.opponentJid
          : null;
      if (!playerJid) {
        throw new AppUserError("Kamu bukan peserta tantangan Suit PvP ini.");
      }
      if (challenge.choices.has(playerJid)) {
        throw new AppUserError("Pilihanmu sudah terkunci! Menunggu lawan memilih.");
      }

      const deps = { db: this.db, profileRepo: this.profileRepo, txRepo: this.txRepo };
      if (playerJid === challenge.opponentJid && !challenge.opponentEscrowed) {
        await escrowSuitOpponent(deps, challenge, nowMs);
        challenge.opponentEscrowed = true;
      }

      challenge.choices.set(playerJid, choice);
      const choiceA = challenge.choices.get(challenge.challengerJid);
      const choiceB = challenge.choices.get(challenge.opponentJid);
      if (!choiceA || !choiceB) {
        return {
          dmReply: `Pilihanmu (*${choice.toUpperCase()}*) terkunci! Menunggu lawan memilih lewat DM bot.`,
          groupBroadcast: null,
        };
      }

      const verdict = evaluateSuitWinner(choiceA, choiceB);
      const tagA = `@${challenge.challengerJid.split("@")[0] ?? challenge.challengerJid}`;
      const tagB = `@${challenge.opponentJid.split("@")[0] ?? challenge.opponentJid}`;
      this.suitChallenges.delete(challenge.groupJid);

      if (verdict === "draw") {
        await settleSuitDraw(deps, challenge, nowMs);
        return {
          dmReply: "Kedua pemain sudah memilih! Hasil diumumkan di grup.",
          groupBroadcast: {
            groupJid: challenge.groupJid,
            mentions: [challenge.challengerJid, challenge.opponentJid],
            text: [
              uiHeader("HASIL SUIT PVP: SERI"),
              `${tagA} (${choiceA.toUpperCase()}) vs ${tagB} (${choiceB.toUpperCase()})`,
              "Hasil seri. Taruhan masing-masing dikembalikan utuh.",
            ].join("\n"),
          },
        };
      }

      const winnerJid = verdict === "a" ? challenge.challengerJid : challenge.opponentJid;
      const loserJid = verdict === "a" ? challenge.opponentJid : challenge.challengerJid;
      const { netWon, winnerXp } = await settleSuitWin(deps, challenge, winnerJid, loserJid, nowMs);
      const tagWinner = `@${winnerJid.split("@")[0] ?? winnerJid}`;
      return {
        dmReply: "Pertandingan Suit selesai! Cek hasil di grup.",
        groupBroadcast: {
          groupJid: challenge.groupJid,
          mentions: [challenge.challengerJid, challenge.opponentJid],
          text: [
            uiHeader("HASIL SUIT PVP"),
            `${tagA} (${choiceA.toUpperCase()}) vs ${tagB} (${choiceB.toUpperCase()})`,
            uiBoldField("Pemenang", `${tagWinner} (+${formatRupiah(netWon)}, pajak kas 5%, +${String(winnerXp)} XP)`),
          ].join("\n"),
        },
      };
    });
  }
}
