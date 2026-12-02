import type { Prisma } from "@prisma/client";
import { toWibDateKey } from "../../../utils/wibDate";
import { CLAN_WAR_COOLDOWN_MS } from "../cooldownCatalog";
import { CLAN_WAR_DEFENDER_COOLDOWN_MS, ELECTION_MAX_CANDIDATES } from "./politics.constants";
import type { ElectionCandidate, GroupElectionSession, GroupPresidency } from "./politics.types";

export function parsePersistedPoliticsSection(
  groupJid: string,
  raw: unknown,
): {
  election: GroupElectionSession | null;
  presidency: GroupPresidency | null;
  lastCoupAt: number;
  clanWarCooldowns: Map<string, number>;
} {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { election: null, presidency: null, lastCoupAt: 0, clanWarCooldowns: new Map() };
  }
  const obj = raw as Record<string, unknown>;

  let election: GroupElectionSession | null = null;
  if (obj.election && typeof obj.election === "object" && !Array.isArray(obj.election)) {
    const e = obj.election as Record<string, unknown>;
    if (
      typeof e.startedByJid === "string" &&
      typeof e.startedAt === "number" &&
      Number.isFinite(e.startedAt) &&
      typeof e.endsAt === "number" &&
      Number.isFinite(e.endsAt)
    ) {
      const candidates: ElectionCandidate[] = [];
      if (Array.isArray(e.candidates)) {
        for (const item of e.candidates) {
          if (candidates.length >= ELECTION_MAX_CANDIDATES) break;
          if (!item || typeof item !== "object" || Array.isArray(item)) continue;
          const c = item as Record<string, unknown>;
          if (typeof c.userJid === "string" && typeof c.slogan === "string") {
            candidates.push({
              userJid: c.userJid,
              slogan: c.slogan.slice(0, 60),
              registeredAt:
                typeof c.registeredAt === "number" && Number.isFinite(c.registeredAt)
                  ? Math.floor(c.registeredAt)
                  : Math.floor(e.startedAt),
            });
          }
        }
      }
      const votes = new Map<string, string>();
      if (e.votes && typeof e.votes === "object" && !Array.isArray(e.votes)) {
        for (const [voter, cand] of Object.entries(e.votes as Record<string, unknown>)) {
          if (typeof cand === "string" && cand.length > 0) {
            votes.set(voter, cand);
          }
        }
      }
      election = {
        groupJid,
        startedByJid: e.startedByJid,
        startedAt: Math.floor(e.startedAt),
        endsAt: Math.floor(e.endsAt),
        candidates,
        votes,
      };
    }
  }

  let presidency: GroupPresidency | null = null;
  if (obj.presidency && typeof obj.presidency === "object" && !Array.isArray(obj.presidency)) {
    const p = obj.presidency as Record<string, unknown>;
    if (
      typeof p.presidentJid === "string" &&
      p.presidentJid.length > 0 &&
      typeof p.termEndsAt === "number" &&
      Number.isFinite(p.termEndsAt)
    ) {
      const totalDistributed =
        typeof p.totalDistributed === "string" && /^\d+$/.test(p.totalDistributed)
          ? BigInt(p.totalDistributed)
          : 0n;
      presidency = {
        groupJid,
        presidentJid: p.presidentJid,
        slogan: typeof p.slogan === "string" ? p.slogan.slice(0, 60) : "",
        electedAt:
          typeof p.electedAt === "number" && Number.isFinite(p.electedAt)
            ? Math.floor(p.electedAt)
            : 0,
        termEndsAt: Math.floor(p.termEndsAt),
        totalDistributed,
        lastBudgetAt:
          typeof p.lastBudgetAt === "number" && Number.isFinite(p.lastBudgetAt)
            ? Math.floor(p.lastBudgetAt)
            : 0,
        lastPeopleSubsidyDay:
          typeof p.lastPeopleSubsidyDay === "string" ? p.lastPeopleSubsidyDay.slice(0, 16) : "",
        coupsRepelled:
          typeof p.coupsRepelled === "number" &&
          Number.isInteger(p.coupsRepelled) &&
          p.coupsRepelled >= 0
            ? p.coupsRepelled
            : 0,
        viaCoup: p.viaCoup === true,
      };
    }
  }

  const lastCoupAt =
    typeof obj.lastCoupAt === "number" && Number.isFinite(obj.lastCoupAt) && obj.lastCoupAt > 0
      ? Math.floor(obj.lastCoupAt)
      : 0;

  const clanWarCooldowns = new Map<string, number>();
  const todayKey = toWibDateKey();
  if (
    obj.clanWarCooldowns &&
    typeof obj.clanWarCooldowns === "object" &&
    !Array.isArray(obj.clanWarCooldowns)
  ) {
    for (const [clanId, ts] of Object.entries(obj.clanWarCooldowns as Record<string, unknown>)) {
      if (clanId.startsWith("wins:")) {
        const parts = clanId.split(":");
        if (parts[1] !== todayKey) continue;
      }
      if (clanWarCooldowns.size >= 50) break;
      if (clanId.length > 0 && typeof ts === "number" && Number.isFinite(ts) && ts > 0) {
        clanWarCooldowns.set(clanId, Math.floor(ts));
      }
    }
  }

  return { election, presidency, lastCoupAt, clanWarCooldowns };
}

export function serializePersistedPoliticsSection(
  election: GroupElectionSession | null,
  presidency: GroupPresidency | null,
  lastCoupAt: number,
  clanWarCooldowns: Map<string, number> | undefined,
  nowMs?: number,
): Prisma.InputJsonValue {
  const votesObj: Record<string, string> = {};
  if (election) {
    for (const [voter, cand] of election.votes.entries()) {
      votesObj[voter] = cand;
    }
  }

  const warCooldownObj: Record<string, number> = {};
  const maxWarCdWindow = Math.max(CLAN_WAR_COOLDOWN_MS, CLAN_WAR_DEFENDER_COOLDOWN_MS);
  const serializeTodayKey = toWibDateKey(nowMs !== undefined ? new Date(nowMs) : new Date());
  if (clanWarCooldowns) {
    for (const [clanId, ts] of clanWarCooldowns.entries()) {
      if (clanId.startsWith("wins:")) {
        const parts = clanId.split(":");
        if (parts[1] !== serializeTodayKey) continue;
      } else if (nowMs !== undefined && nowMs - ts >= maxWarCdWindow) {
        continue;
      }
      warCooldownObj[clanId] = Math.floor(ts);
    }
  }

  return {
    election: election
      ? {
          startedByJid: election.startedByJid,
          startedAt: election.startedAt,
          endsAt: election.endsAt,
          candidates: election.candidates.map((c) => ({
            userJid: c.userJid,
            slogan: c.slogan,
            registeredAt: c.registeredAt,
          })),
          votes: votesObj,
        }
      : null,
    presidency: presidency
      ? {
          presidentJid: presidency.presidentJid,
          slogan: presidency.slogan,
          electedAt: presidency.electedAt,
          termEndsAt: presidency.termEndsAt,
          totalDistributed: presidency.totalDistributed.toString(),
          lastBudgetAt: presidency.lastBudgetAt,
          ...(presidency.lastPeopleSubsidyDay
            ? { lastPeopleSubsidyDay: presidency.lastPeopleSubsidyDay }
            : {}),
          coupsRepelled: presidency.coupsRepelled,
          viaCoup: presidency.viaCoup,
        }
      : null,
    lastCoupAt: Math.max(0, Math.floor(lastCoupAt)),
    clanWarCooldowns: warCooldownObj,
  };
}
