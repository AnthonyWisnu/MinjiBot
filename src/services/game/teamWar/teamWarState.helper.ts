import { logger } from "../../../config/logger";
import { AppUserError } from "../../../errors/appUserError";
import { formatRemainingDuration } from "../../../utils/currency";
import { WAR_SESSION_COOLDOWN_MS } from "../../rpg/cooldownCatalog";
import { refundWarEntries } from "../teamWarSettlement";
import {
  MAX_WAR_COOLDOWNS,
  type TeamWarDeps,
  type TeamWarSession,
  type TeamWarStore,
  type WarFighter,
} from "./teamWar.models";

export function enqueueWarRefund(
  store: TeamWarStore,
  deps: TeamWarDeps,
  session: TeamWarSession,
  note: string,
): void {
  const p = refundWarEntries({
    db: deps.db,
    profileRepo: deps.profileRepo,
    txRepo: deps.txRepo,
    session,
    note,
  })
    .catch((error: unknown) => {
      logger.warn({ err: error, groupJid: session.groupJid, note }, "TeamWar escrow refund skipped");
    })
    .finally(() => {
      store.pendingRefunds.delete(p);
    });
  store.pendingRefunds.add(p);
}

export async function flushWarRefunds(store: TeamWarStore): Promise<void> {
  if (store.pendingRefunds.size === 0) return;
  await Promise.allSettled([...store.pendingRefunds]);
}

export function sweepExpiredWars(store: TeamWarStore, deps: TeamWarDeps, nowMs: number): void {
  for (const [k, s] of store.sessions.entries()) {
    if (s.expiresAt <= nowMs) {
      store.sessions.delete(k);
      enqueueWarRefund(store, deps, s, "team_war_timeout_refund");
    }
  }
}

export function assertWarSessionCooldown(
  store: TeamWarStore,
  groupJid: string,
  userJid: string,
  nowMs: number,
): void {
  const key = `${groupJid}::${userJid}`;
  const endedAt = store.lastWarEndedAt.get(key) ?? 0;
  const elapsed = nowMs - endedAt;
  if (endedAt > 0 && elapsed < WAR_SESSION_COOLDOWN_MS) {
    throw new AppUserError(
      `Pasukanmu masih pemulihan pasca perang! Tunggu *${formatRemainingDuration(WAR_SESSION_COOLDOWN_MS - elapsed)}* lagi.`,
    );
  }
}

export function recordWarEndCooldowns(
  store: TeamWarStore,
  groupJid: string,
  fighters: WarFighter[],
  nowMs: number,
): void {
  for (const f of fighters) {
    if (store.lastWarEndedAt.size >= MAX_WAR_COOLDOWNS) {
      const oldestKey = store.lastWarEndedAt.keys().next().value;
      if (oldestKey) store.lastWarEndedAt.delete(oldestKey);
    }
    store.lastWarEndedAt.set(`${groupJid}::${f.userJid}`, nowMs);
  }
}
