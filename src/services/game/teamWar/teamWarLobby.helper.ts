import { AppUserError } from "../../../errors/appUserError";
import { formatRupiah } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { escrowWarEntry } from "../teamWarSettlement";
import {
  MAX_WAR_ROOMS,
  WAR_MAX_BET,
  WAR_MAX_PER_TEAM,
  WAR_MIN_BET,
  WAR_TTL_MS,
  type TeamWarDeps,
  type TeamWarSession,
  type TeamWarStore,
  type WarTeam,
} from "./teamWar.models";
import {
  assertWarSessionCooldown,
  enqueueWarRefund,
  flushWarRefunds,
  sweepExpiredWars,
} from "./teamWarState.helper";

export async function createWarLobby(
  store: TeamWarStore,
  deps: TeamWarDeps,
  groupJid: string,
  hostJid: string,
  betPerPlayer: bigint,
  nowMs: number,
): Promise<TeamWarSession> {
  return store.mutex.run(groupJid, async () => {
    sweepExpiredWars(store, deps, nowMs);
    await flushWarRefunds(store);
    if (store.sessions.has(groupJid)) {
      throw new AppUserError("Sudah ada sesi .war aktif di grup ini! Ketik *.war status*.");
    }
    if (betPerPlayer < WAR_MIN_BET || betPerPlayer > WAR_MAX_BET) {
      throw new AppUserError(
        `Taruhan perang antara ${formatRupiah(WAR_MIN_BET)} sampai ${formatRupiah(WAR_MAX_BET)}.`,
      );
    }

    const normHost = normalizeUserJid(hostJid);
    assertWarSessionCooldown(store, groupJid, normHost, nowMs);
    const { swordLevel, armorLevel } = await escrowWarEntry({
      db: deps.db,
      profileRepo: deps.profileRepo,
      txRepo: deps.txRepo,
      groupJid,
      userJid: normHost,
      betPerPlayer,
      nowMs,
    });

    if (store.sessions.size >= MAX_WAR_ROOMS) {
      const oldest = store.sessions.keys().next().value;
      if (oldest) {
        const evicted = store.sessions.get(oldest);
        store.sessions.delete(oldest);
        if (evicted) enqueueWarRefund(store, deps, evicted, "team_war_capacity_refund");
      }
    }

    const session: TeamWarSession = {
      groupJid,
      hostJid: normHost,
      betPerPlayer,
      phase: "lobby",
      fighters: [
        {
          userJid: normHost,
          team: "a",
          hp: 100,
          swordLevel,
          armorLevel,
          lastAttackAt: 0,
        },
      ],
      createdAt: nowMs,
      expiresAt: nowMs + WAR_TTL_MS,
    };

    store.sessions.set(groupJid, session);
    return session;
  });
}

export async function joinWarTeam(
  store: TeamWarStore,
  deps: TeamWarDeps,
  groupJid: string,
  userJid: string,
  team: WarTeam,
  nowMs: number,
): Promise<TeamWarSession> {
  return store.mutex.run(groupJid, async () => {
    sweepExpiredWars(store, deps, nowMs);
    await flushWarRefunds(store);
    const session = store.sessions.get(groupJid);
    if (!session) {
      throw new AppUserError("Belum ada lobby perang! Ketik *.war buat <taruhan>* untuk mulai.");
    }
    if (session.phase !== "lobby") {
      throw new AppUserError("Perang sedang berlangsung! Tunggu selesai untuk ikut ronde baru.");
    }

    const normUser = normalizeUserJid(userJid);
    assertWarSessionCooldown(store, groupJid, normUser, nowMs);
    if (session.fighters.some((f) => f.userJid === normUser)) {
      throw new AppUserError("Kamu sudah terdaftar di perang ini.");
    }

    const teamCount = session.fighters.filter((f) => f.team === team).length;
    if (teamCount >= WAR_MAX_PER_TEAM) {
      throw new AppUserError(
        `Tim ${team.toUpperCase()} sudah penuh (maks ${String(WAR_MAX_PER_TEAM)} pemain).`,
      );
    }

    const { swordLevel, armorLevel } = await escrowWarEntry({
      db: deps.db,
      profileRepo: deps.profileRepo,
      txRepo: deps.txRepo,
      groupJid,
      userJid: normUser,
      betPerPlayer: session.betPerPlayer,
      nowMs,
    });

    const fighter = {
      userJid: normUser,
      team,
      hp: 100,
      swordLevel,
      armorLevel,
      lastAttackAt: 0,
    };
    const live = store.sessions.get(groupJid);
    if (
      live !== session
      || live.phase !== "lobby"
      || live.fighters.some((f) => f.userJid === normUser)
      || live.fighters.filter((f) => f.team === team).length >= WAR_MAX_PER_TEAM
    ) {
      enqueueWarRefund(store, deps, { ...session, fighters: [fighter] }, "team_war_join_abort_refund");
      throw new AppUserError("Lobby perang sudah berubah/mulai saat mendaftar; taruhanmu dikembalikan.");
    }

    live.fighters.push(fighter);
    return live;
  });
}

export function startWarSession(
  store: TeamWarStore,
  deps: TeamWarDeps,
  groupJid: string,
  actorJid: string,
  nowMs: number,
): TeamWarSession {
  sweepExpiredWars(store, deps, nowMs);
  const session = store.sessions.get(groupJid);
  if (!session) {
    throw new AppUserError("Belum ada lobby perang di grup ini.");
  }
  if (session.phase !== "lobby") {
    throw new AppUserError("Perang sudah dimulai!");
  }

  const normActor = normalizeUserJid(actorJid);
  if (session.hostJid !== normActor) {
    throw new AppUserError("Hanya host pembuat lobby yang bisa menjalankan *.war mulai*.");
  }

  const teamACount = session.fighters.filter((f) => f.team === "a").length;
  const teamBCount = session.fighters.filter((f) => f.team === "b").length;
  if (teamACount === 0 || teamBCount === 0) {
    throw new AppUserError("Minimal harus ada 1 pemain di Tim A dan 1 pemain di Tim B!");
  }
  if (Math.abs(teamACount - teamBCount) > 1) {
    throw new AppUserError("Selisih jumlah pemain antara Tim A dan Tim B maksimal 1 orang!");
  }

  session.phase = "active";
  session.expiresAt = nowMs + WAR_TTL_MS;
  return session;
}

export function cancelWarSession(
  store: TeamWarStore,
  deps: TeamWarDeps,
  groupJid: string,
  actorJid: string,
  isAdminOrOwner: boolean,
  nowMs: number,
): void {
  sweepExpiredWars(store, deps, nowMs);
  const session = store.sessions.get(groupJid);
  if (!session) {
    throw new AppUserError("Tidak ada sesi perang aktif di grup ini.");
  }
  const normActor = normalizeUserJid(actorJid);
  if (!isAdminOrOwner && session.hostJid !== normActor) {
    throw new AppUserError("Hanya host atau Admin grup yang bisa membatalkan perang.");
  }
  store.sessions.delete(groupJid);
  enqueueWarRefund(store, deps, session, "team_war_cancel_refund");
}
