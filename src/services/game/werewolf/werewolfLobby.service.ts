import { AppUserError } from "../../../errors/appUserError";
import { formatRemainingDuration } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { uiBoldField, uiField, uiHeader, uiSection } from "../../../utils/mobileUi";
import { MemberEconomyService } from "../../member/memberEconomy.service";
import { WEREWOLF_MIN_PLAYERS, WEREWOLF_MAX_PLAYERS, WEREWOLF_TTL_MS, MAX_WEREWOLF_ROOMS, ROLE_LABELS, ROLE_INSTRUCTIONS, assignWerewolfRoles, formatRosterLines, phoneOf, fisherYatesShuffle } from "./werewolf.models";
import type { WerewolfSession, WerewolfPlayer, WerewolfStartResult, WerewolfEconomy } from "./werewolf.models";

const WEREWOLF_SESSION_COOLDOWN_MS = 15 * 60 * 1000;

export class WerewolfLobby {
protected readonly sessions = new Map<string, WerewolfSession>();
protected readonly lastSessionEndedAt = new Map<string, number>();

constructor(
    protected readonly economy: WerewolfEconomy = new MemberEconomyService(),
    protected readonly shuffleFn: <T>(arr: T[]) => T[] = fisherYatesShuffle,
  ) {}

clearCacheForSeasonReset(): void {
    this.sessions.clear();
    this.lastSessionEndedAt.clear();
  }

getSession(groupJid: string, nowMs = Date.now()): WerewolfSession | null {
    this.sweepExpired(nowMs);
    return this.sessions.get(groupJid) ?? null;
  }

findSessionForPlayer(
    candidateJids: readonly string[],
    nowMs = Date.now(),
  ): { session: WerewolfSession; player: WerewolfPlayer } | null {
    this.sweepExpired(nowMs);
    const normalizedSet = new Set(candidateJids.map((j) => normalizeUserJid(j)).filter(Boolean));
    for (const session of this.sessions.values()) {
      const player = session.players.find((p) => normalizedSet.has(normalizeUserJid(p.userJid)));
      if (player) {
        return { session, player };
      }
    }
    return null;
  }

createLobby(groupJid: string, hostJid: string, nowMs = Date.now()): WerewolfSession {
    this.sweepExpired(nowMs);
    const existing = this.sessions.get(groupJid);
    if (existing) {
      throw new AppUserError(
        "Sudah ada sesi Werewolf aktif di grup ini! Ketik *.ww join* atau *.ww status*.",
      );
    }

    if (this.sessions.size >= MAX_WEREWOLF_ROOMS) {
      const oldest = this.sessions.keys().next().value;
      if (oldest) this.sessions.delete(oldest);
    }

    const normHost = normalizeUserJid(hostJid);
    const session: WerewolfSession = {
      groupJid,
      hostJid: normHost,
      phase: "lobby",
      dayNumber: 0,
      players: [{ slot: 1, userJid: normHost, role: "warga", alive: true }],
      createdAt: nowMs,
      expiresAt: nowMs + WEREWOLF_TTL_MS,
      nightKillTargetSlot: null,
      nightGuardTargetSlot: null,
      nightActedSlots: new Set(),
      dayVotes: new Map(),
    };
    this.sessions.set(groupJid, session);
    return session;
  }

joinLobby(groupJid: string, userJid: string, nowMs = Date.now()): WerewolfSession {
    this.sweepExpired(nowMs);
    const session = this.sessions.get(groupJid);
    if (!session) {
      throw new AppUserError("Belum ada lobby Werewolf. Ketik *.ww buat* untuk membuat!");
    }
    if (session.phase !== "lobby") {
      throw new AppUserError("Permainan Werewolf sedang berlangsung, tidak bisa join di tengah ronde.");
    }

    const normUser = normalizeUserJid(userJid);
    if (session.players.some((p) => p.userJid === normUser)) {
      throw new AppUserError("Kamu sudah terdaftar di lobby Werewolf ini.");
    }
    if (session.players.length >= WEREWOLF_MAX_PLAYERS) {
      throw new AppUserError(
        `Lobby Werewolf sudah penuh (${String(WEREWOLF_MAX_PLAYERS)}/${String(WEREWOLF_MAX_PLAYERS)} pemain).`,
      );
    }

    session.players.push({
      slot: session.players.length + 1,
      userJid: normUser,
      role: "warga",
      alive: true,
    });
    return session;
  }

leaveLobby(groupJid: string, userJid: string, nowMs = Date.now()): { cancelled: boolean; session: WerewolfSession } {
    this.sweepExpired(nowMs);
    const session = this.sessions.get(groupJid);
    if (session?.phase !== "lobby") {
      throw new AppUserError("Tidak ada lobby Werewolf yang bisa ditinggalkan.");
    }

    const normUser = normalizeUserJid(userJid);
    const idx = session.players.findIndex((p) => p.userJid === normUser);
    if (idx < 0) {
      throw new AppUserError("Kamu belum bergabung di lobby Werewolf ini.");
    }

    session.players.splice(idx, 1);
    if (session.players.length === 0) {
      this.sessions.delete(groupJid);
      return { cancelled: true, session };
    }

    session.players.forEach((p, i) => {
      p.slot = i + 1;
    });
    if (session.hostJid === normUser && session.players[0]) {
      session.hostJid = session.players[0].userJid;
    }

    return { cancelled: false, session };
  }

stopSession(groupJid: string, actorJid: string, isAdminOrOwner: boolean, nowMs = Date.now()): void {
    this.sweepExpired(nowMs);
    const session = this.sessions.get(groupJid);
    if (!session) {
      throw new AppUserError("Tidak ada sesi Werewolf aktif di grup ini.");
    }
    const normActor = normalizeUserJid(actorJid);
    if (!isAdminOrOwner && session.hostJid !== normActor) {
      throw new AppUserError("Hanya host atau Admin grup yang bisa menghentikan sesi Werewolf.");
    }
    this.sessions.delete(groupJid);
  }

startGame(groupJid: string, actorJid: string, nowMs = Date.now()): WerewolfStartResult {
    this.sweepExpired(nowMs);
    const session = this.sessions.get(groupJid);
    if (!session) {
      throw new AppUserError("Belum ada lobby Werewolf. Ketik *.ww buat* terlebih dahulu.");
    }
    if (session.phase !== "lobby") {
      throw new AppUserError("Permainan Werewolf sudah berjalan.");
    }

    const normActor = normalizeUserJid(actorJid);
    if (session.hostJid !== normActor) {
      throw new AppUserError("Hanya host pembuat lobby yang bisa menjalankan *.ww mulai*.");
    }
    if (session.players.length < WEREWOLF_MIN_PLAYERS) {
      throw new AppUserError(
        `Minimal butuh ${String(WEREWOLF_MIN_PLAYERS)} pemain untuk memulai Werewolf (saat ini ${String(session.players.length)} pemain).`,
      );
    }
    const endedAt = this.lastSessionEndedAt.get(groupJid) ?? 0;
    if (endedAt > 0 && nowMs - endedAt < WEREWOLF_SESSION_COOLDOWN_MS) {
      const rem = WEREWOLF_SESSION_COOLDOWN_MS - (nowMs - endedAt);
      throw new AppUserError(`Desa baru selesai bertarung! Bisa *.ww mulai* lagi dalam *${formatRemainingDuration(rem)}*.`);
    }

    const assigned = assignWerewolfRoles(session.players.length, this.shuffleFn);
    session.players.forEach((p, idx) => {
      p.role = assigned[idx] ?? "warga";
      p.alive = true;
    });
    session.phase = "night";
    session.dayNumber = 1;
    session.expiresAt = nowMs + WEREWOLF_TTL_MS;
    session.nightKillTargetSlot = null;
    session.nightGuardTargetSlot = null;
    session.nightActedSlots.clear();
    session.dayVotes.clear();

    const rosterText = formatRosterLines(session.players);
    const wolfSlots = session.players
      .filter((p) => p.role === "werewolf")
      .map((p) => `#${String(p.slot)} (@${phoneOf(p.userJid)})`);

    const dmPayloads = session.players.map((p) => {
      const teamInfo =
        p.role === "werewolf" && wolfSlots.length > 1
          ? `Rekan Werewolf kamu: ${wolfSlots.join(", ")}`
          : null;
      return {
        userJid: p.userJid,
        text: [
          uiHeader("PERAN WEREWOLF KAMU"),
          uiBoldField("Peran", ROLE_LABELS[p.role]),
          uiField("Nomor", `#${String(p.slot)}`),
          ...(teamInfo ? [teamInfo] : []),
          "",
          ROLE_INSTRUCTIONS[p.role],
          "",
          uiSection("Daftar Pemain"),
          rosterText,
        ].join("\n"),
      };
    });

    return { session, dmPayloads };
  }

protected sweepExpired(nowMs: number): void {
    for (const [k, s] of this.sessions.entries()) {
      if (s.expiresAt <= nowMs) {
        this.sessions.delete(k);
      }
    }
  }
}
