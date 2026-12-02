import { AppUserError } from "../../../errors/appUserError";
import { normalizeUserJid } from "../../../utils/jid";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { settleTeamWar } from "../teamWarSettlement";
import {
  WAR_ATTACK_COOLDOWN_MS,
  WAR_LOSE_XP,
  WAR_VICTORY_BONUS_PER_WINNER,
  WAR_WIN_XP,
  type TeamWarDeps,
  type TeamWarStore,
  type WarAttackOutcome,
} from "./teamWar.models";
import { recordWarEndCooldowns, sweepExpiredWars } from "./teamWarState.helper";

export async function executeWarAttack(
  store: TeamWarStore,
  deps: TeamWarDeps,
  groupJid: string,
  attackerJid: string,
  targetJid: string,
  nowMs: number,
): Promise<WarAttackOutcome> {
  return store.mutex.run(groupJid, async () => {
    sweepExpiredWars(store, deps, nowMs);
    const session = store.sessions.get(groupJid);
    if (session?.phase !== "active") {
      throw new AppUserError("Tidak ada perang aktif di grup ini. Mulai dulu dengan *.war buat*!");
    }

    const normAttacker = normalizeUserJid(attackerJid);
    const normTarget = normalizeUserJid(targetJid);
    const attacker = session.fighters.find((f) => f.userJid === normAttacker);
    if (!attacker) {
      throw new AppUserError("Kamu bukan peserta perang ini.");
    }
    if (attacker.hp <= 0) {
      throw new AppUserError("Kamu sudah tumbang (0 HP) dan tidak bisa menyerang lagi.");
    }

    const elapsed = nowMs - attacker.lastAttackAt;
    if (attacker.lastAttackAt > 0 && elapsed < WAR_ATTACK_COOLDOWN_MS) {
      const waitSec = Math.ceil((WAR_ATTACK_COOLDOWN_MS - elapsed) / 1000);
      throw new AppUserError(`Tunggu *${String(waitSec)} detik* lagi sebelum menyerang kembali!`);
    }

    const target = session.fighters.find((f) => f.userJid === normTarget);
    if (!target) {
      throw new AppUserError("Target yang kamu tag bukan peserta perang ini.");
    }
    if (target.team === attacker.team) {
      throw new AppUserError("Jangan serang teman satu tim sendiri!");
    }
    if (target.hp <= 0) {
      throw new AppUserError("Target tersebut sudah tumbang (0 HP). Pilih lawan lain!");
    }

    attacker.lastAttackAt = nowMs;
    const baseDmg = deps.random.intBetween(22, 42);
    const damage = Math.max(12, baseDmg + attacker.swordLevel * 4 - target.armorLevel * 2);
    target.hp = Math.max(0, target.hp - damage);
    const targetEliminated = target.hp === 0;

    const enemyAlive = session.fighters.some((f) => f.team === target.team && f.hp > 0);
    if (enemyAlive) {
      return {
        attackerJid: normAttacker,
        targetJid: normTarget,
        damage,
        targetHpAfter: target.hp,
        targetEliminated,
        winningTeam: null,
        rewardPerWinner: 0n,
        winnerJids: [],
        loserJids: [],
        session,
      };
    }

    // Team wins! Settle pot + victory bonus atomically
    store.sessions.delete(groupJid);
    const winningTeam = attacker.team;
    const winners = session.fighters.filter((f) => f.team === winningTeam);
    const losers = session.fighters.filter((f) => f.team !== winningTeam);
    const winnerXpGained = applyGroupXpEvent(groupJid, WAR_WIN_XP, nowMs);
    const loserXpGained = applyGroupXpEvent(groupJid, WAR_LOSE_XP, nowMs);

    const rewardPerWinner = await settleTeamWar({
      db: deps.db,
      profileRepo: deps.profileRepo,
      txRepo: deps.txRepo,
      session,
      winners,
      losers,
      winnerXpGained,
      loserXpGained,
      nowMs,
      maxVictoryBonus: WAR_VICTORY_BONUS_PER_WINNER,
    });

    recordWarEndCooldowns(store, groupJid, session.fighters, nowMs);

    return {
      attackerJid: normAttacker,
      targetJid: normTarget,
      damage,
      targetHpAfter: target.hp,
      targetEliminated,
      winningTeam,
      rewardPerWinner,
      winnerXpGained,
      winnerJids: winners.map((w) => w.userJid),
      loserJids: losers.map((l) => l.userJid),
      session,
    };
  });
}
