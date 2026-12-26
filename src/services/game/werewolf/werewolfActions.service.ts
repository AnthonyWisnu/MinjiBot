import { AppUserError } from "../../../errors/appUserError";
import { normalizeUserJid } from "../../../utils/jid";
import { uiBoldField, uiHeader } from "../../../utils/mobileUi";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { WEREWOLF_WIN_MONEY, WEREWOLF_WIN_XP, WEREWOLF_WIN_POINTS, WEREWOLF_LOSE_XP, ROLE_LABELS, ROLE_INSTRUCTIONS, formatRosterLines, phoneOf } from "./werewolf.models";
import type { WerewolfRole, WerewolfSession, WerewolfPlayer, WerewolfNightActionResult, WerewolfNightResolution, WerewolfDayVoteResult, WerewolfDayResolution, WerewolfWinnerSummary } from "./werewolf.models";
import { WerewolfLobby } from "./werewolfLobby.service";
import { settleSocialGameWinner } from "../rewards/socialGameRewards";

export class WerewolfActions extends WerewolfLobby {
async performNightAction(
    candidateJids: readonly string[],
    action: "bunuh" | "terawang" | "lindungi",
    targetSlot: number,
    nowMs = Date.now(),
  ): Promise<WerewolfNightActionResult> {
    const found = this.findSessionForPlayer(candidateJids, nowMs);
    if (!found) {
      throw new AppUserError("Kamu tidak sedang bermain di sesi Werewolf aktif mana pun.");
    }

    const { session, player } = found;
    if (session.phase !== "night") {
      throw new AppUserError("Aksi malam hanya bisa dilakukan saat fase MALAM.");
    }
    if (!player.alive) {
      throw new AppUserError("Kamu sudah tereliminasi dan tidak bisa melakukan aksi malam.");
    }

    const expectedRole: Record<typeof action, WerewolfRole> = {
      bunuh: "werewolf",
      terawang: "seer",
      lindungi: "guardian",
    };
    if (player.role !== expectedRole[action]) {
      throw new AppUserError(`Perintah *.ww ${action}* bukan untuk peranmu (${ROLE_LABELS[player.role]}).`);
    }

    if (session.nightActedSlots.has(player.slot)) {
      throw new AppUserError("Kamu sudah memakai aksi malammu di malam ini.");
    }

    const target = session.players.find((p) => p.slot === targetSlot);
    if (!target?.alive) {
      throw new AppUserError(`Pemain nomor #${String(targetSlot)} tidak ditemukan atau sudah gugur.`);
    }
    if (action === "bunuh" && target.role === "werewolf") {
      throw new AppUserError("Werewolf tidak bisa membunuh sesama Werewolf!");
    }

    session.nightActedSlots.add(player.slot);

    let dmReply: string;
    if (action === "bunuh") {
      session.nightKillTargetSlot = target.slot;
      dmReply = `Target serangan malam ini dikunci pada pemain #${String(target.slot)} (@${phoneOf(target.userJid)}).`;
    } else if (action === "lindungi") {
      session.nightGuardTargetSlot = target.slot;
      dmReply = `Kamu menjaga pemain #${String(target.slot)} (@${phoneOf(target.userJid)}) malam ini.`;
    } else {
      const verdict = target.role === "werewolf" ? "WEREWOLF! (Bahaya!)" : "BUKAN Werewolf (Aman).";
      dmReply = `Hasil penerawangan #${String(target.slot)} (@${phoneOf(target.userJid)}): *${verdict}*`;
    }

    const allSpecialsDone = this.areAllAliveNightRolesActed(session);
    const autoResolvedDay = allSpecialsDone ? await this.resolveNight(session.groupJid, nowMs) : null;

    return {
      groupJid: session.groupJid,
      actorSlot: player.slot,
      dmReply,
      autoResolvedDay,
    };
  }

async resolveNight(groupJid: string, nowMs = Date.now()): Promise<WerewolfNightResolution> {
    this.sweepExpired(nowMs);
    const session = this.sessions.get(groupJid);
    if (session?.phase !== "night") {
      throw new AppUserError("Saat ini bukan fase malam Werewolf.");
    }

    let killedPlayer: WerewolfPlayer | null = null;
    let savedByGuardian = false;

    if (session.nightKillTargetSlot !== null) {
      if (session.nightKillTargetSlot === session.nightGuardTargetSlot) {
        savedByGuardian = true;
      } else {
        const victim = session.players.find(
          (p) => p.slot === session.nightKillTargetSlot && p.alive,
        );
        if (victim) {
          victim.alive = false;
          killedPlayer = victim;
        }
      }
    }

    session.nightKillTargetSlot = null;
    session.nightGuardTargetSlot = null;
    session.nightActedSlots.clear();
    session.dayVotes.clear();
    session.phase = "day";

    const winner = await this.checkAndSettleWinner(session, nowMs);
    return {
      groupJid,
      dayNumber: session.dayNumber,
      killedPlayer,
      savedByGuardian,
      winner,
      session,
    };
  }

async castDayVote(
    groupJid: string,
    voterJid: string,
    targetSlot: number,
    nowMs = Date.now(),
  ): Promise<WerewolfDayVoteResult> {
    this.sweepExpired(nowMs);
    const session = this.sessions.get(groupJid);
    if (session?.phase !== "day") {
      throw new AppUserError("Voting hanya bisa dilakukan saat fase SIANG di grup.");
    }

    const normVoter = normalizeUserJid(voterJid);
    const voter = session.players.find((p) => p.userJid === normVoter);
    if (!voter?.alive) {
      throw new AppUserError("Hanya pemain yang masih hidup di sesi ini yang bisa ikut voting.");
    }

    const target = session.players.find((p) => p.slot === targetSlot && p.alive);
    if (!target) {
      throw new AppUserError(`Pemain nomor #${String(targetSlot)} tidak valid atau sudah gugur.`);
    }

    session.dayVotes.set(voter.slot, target.slot);
    const aliveCount = session.players.filter((p) => p.alive).length;
    const votedCount = session.dayVotes.size;

    const autoResolved =
      votedCount >= aliveCount ? await this.resolveDayVote(groupJid, nowMs) : null;

    return {
      voterSlot: voter.slot,
      targetSlot: target.slot,
      votedCount,
      aliveCount,
      autoResolved,
    };
  }

async resolveDayVote(groupJid: string, nowMs = Date.now()): Promise<WerewolfDayResolution> {
    this.sweepExpired(nowMs);
    const session = this.sessions.get(groupJid);
    if (session?.phase !== "day") {
      throw new AppUserError("Saat ini bukan fase voting siang Werewolf.");
    }

    const tally = new Map<number, number>();
    for (const targetSlot of session.dayVotes.values()) {
      tally.set(targetSlot, (tally.get(targetSlot) ?? 0) + 1);
    }

    let topSlot: number | null = null;
    let topVotes = 0;
    let isTie = false;

    for (const [slot, count] of tally.entries()) {
      if (count > topVotes) {
        topVotes = count;
        topSlot = slot;
        isTie = false;
      } else if (count === topVotes && count > 0) {
        isTie = true;
      }
    }

    let eliminatedPlayer: WerewolfPlayer | null = null;
    if (!isTie && topSlot !== null) {
      const target = session.players.find((p) => p.slot === topSlot && p.alive);
      if (target) {
        target.alive = false;
        eliminatedPlayer = target;
      }
    }

    session.dayVotes.clear();
    const winner = await this.checkAndSettleWinner(session, nowMs);

    const nextNightDmPrompts: { userJid: string; text: string }[] = [];
    if (!winner) {
      session.phase = "night";
      session.dayNumber += 1;
      session.nightActedSlots.clear();
      session.nightKillTargetSlot = null;
      session.nightGuardTargetSlot = null;
      const aliveRoster = formatRosterLines(session.players);

      for (const p of session.players) {
        if (p.alive && p.role !== "warga") {
          nextNightDmPrompts.push({
            userJid: p.userJid,
            text: [
              uiHeader(`MALAM KE-${String(session.dayNumber)}`),
              uiBoldField("Peranmu", ROLE_LABELS[p.role]),
              ROLE_INSTRUCTIONS[p.role],
              "",
              aliveRoster,
            ].join("\n"),
          });
        }
      }
    }

    return {
      groupJid,
      eliminatedPlayer,
      wasTie: isTie,
      winner,
      nextNightDmPrompts,
      session,
    };
  }

private areAllAliveNightRolesActed(session: WerewolfSession): boolean {
    const aliveWolves = session.players.filter((p) => p.alive && p.role === "werewolf");
    const wolfActed =
      aliveWolves.length === 0 || aliveWolves.some((w) => session.nightActedSlots.has(w.slot));
    const seerDone = session.players
      .filter((p) => p.alive && p.role === "seer")
      .every((p) => session.nightActedSlots.has(p.slot));
    const guardDone = session.players
      .filter((p) => p.alive && p.role === "guardian")
      .every((p) => session.nightActedSlots.has(p.slot));
    return wolfActed && seerDone && guardDone;
  }

private async checkAndSettleWinner(
    session: WerewolfSession,
    nowMs = Date.now(),
  ): Promise<WerewolfWinnerSummary | null> {
    const aliveWolves = session.players.filter((p) => p.alive && p.role === "werewolf");
    const aliveVillagers = session.players.filter((p) => p.alive && p.role !== "werewolf");

    let winningTeam: "werewolf" | "warga" | null = null;
    if (aliveWolves.length === 0) {
      winningTeam = "warga";
    } else if (aliveWolves.length >= aliveVillagers.length) {
      winningTeam = "werewolf";
    }

    if (!winningTeam) {
      return null;
    }

    this.sessions.delete(session.groupJid);
    this.lastSessionEndedAt.set(session.groupJid, nowMs);
    const winners = session.players.filter((p) =>
      winningTeam === "werewolf" ? p.role === "werewolf" : p.role !== "werewolf",
    );
    const losers = session.players.filter((p) => !winners.includes(p));
    const correlationId = generateCorrelationId();

    await Promise.allSettled([
      ...winners.map((w) => settleSocialGameWinner(this.economy, {
        groupJid: session.groupJid, userJid: w.userJid, money: WEREWOLF_WIN_MONEY,
        points: WEREWOLF_WIN_POINTS, xp: WEREWOLF_WIN_XP,
        idempotencyKey: `werewolf:${session.groupJid}:${String(session.createdAt)}:${w.userJid}`,
        correlationId, note: `werewolf_win_${winningTeam}`,
      })),
      ...losers.map((l) =>
        this.economy.creditXp({
          groupJid: session.groupJid,
          userJid: l.userJid,
          amount: WEREWOLF_LOSE_XP,
          type: "GAME_REWARD",
          correlationId,
          note: "werewolf_lose_xp",
        }),
      ),
    ]);

    return {
      winningTeam,
      winners,
      losers,
      rewardMoneyBase: WEREWOLF_WIN_MONEY,
      rewardXp: WEREWOLF_WIN_XP,
      rewardPoints: WEREWOLF_WIN_POINTS,
    };
  }
}
