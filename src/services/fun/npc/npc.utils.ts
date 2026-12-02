import type { GroupNpcClaimEntry } from "./npc.types";
import { type NpcCharacterGender, type NpcPartnerRelation, type NpcPartnerEntry } from "../../rpg/rpgState";
import { normalizeUserJid } from "../../../utils/jid";
import { type Prisma } from "@prisma/client";
import { ANIME_CHARACTER_ALIASES } from "../../info/geek/characterAlias.catalog";
import { normalizeCharacterQuery } from "../../info/geek/characterSearch.helper";
export function normalizeGender(raw: string | null | undefined): NpcCharacterGender {
  const val = (raw ?? "").trim().toLowerCase();
  if (val === "female" || val === "f" || val === "perempuan" || val === "wanita") return "female";
  if (val === "male" || val === "m" || val === "laki-laki" || val === "pria") return "male";
  return "other";
}

export function defaultMarriageRelation(
  gender: NpcCharacterGender,
  requested?: string,
): NpcPartnerRelation {
  const req = (requested ?? "").trim().toLowerCase();
  if (req === "istri" || req === "waifu" || req === "wife") return "istri";
  if (req === "suami" || req === "husbando" || req === "husband") return "suami";
  if (gender === "female") return "istri";
  if (gender === "male") return "suami";
  return "pasangan";
}

export function formatNpcRelationLabel(relation: NpcPartnerRelation): string {
  switch (relation) {
    case "istri":
      return "Istri Sah";
    case "suami":
      return "Suami Sah";
    case "pasangan":
      return "Pasangan Sah";
    case "pacar":
      return "Pacar";
  }
}

export function parsePersistedNpcClaims(raw: unknown): Map<string, GroupNpcClaimEntry> {
  const map = new Map<string, GroupNpcClaimEntry>();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return map;
  }
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!val || typeof val !== "object" || Array.isArray(val)) continue;
    const rec = val as Record<string, unknown>;
    if (
      typeof rec.ownerJid === "string" &&
      rec.ownerJid.length > 0 &&
      typeof rec.name === "string" &&
      rec.name.length > 0
    ) {
      const relation: NpcPartnerRelation =
        rec.relation === "istri" ||
        rec.relation === "suami" ||
        rec.relation === "pasangan" ||
        rec.relation === "pacar"
          ? rec.relation
          : "pacar";
      map.set(key, {
        characterKey: key,
        ownerJid: normalizeUserJid(rec.ownerJid),
        name: rec.name.slice(0, 64),
        sourceTitle: typeof rec.sourceTitle === "string" ? rec.sourceTitle.slice(0, 80) : "Anime/Game",
        relation,
        claimedAt:
          typeof rec.claimedAt === "number" && Number.isFinite(rec.claimedAt)
            ? Math.floor(rec.claimedAt)
            : 0,
      });
    }
  }
  return map;
}

export function serializePersistedNpcClaims(
  claims: Map<string, GroupNpcClaimEntry>,
): Prisma.InputJsonValue | null {
  if (claims.size === 0) return null;
  const out: Record<string, Record<string, string | number>> = {};
  for (const [key, entry] of claims.entries()) {
    out[key] = {
      ownerJid: entry.ownerJid,
      name: entry.name,
      sourceTitle: entry.sourceTitle,
      relation: entry.relation,
      claimedAt: entry.claimedAt,
    };
  }
  return out;
}

export function matchesNpcQuery(
  name: string,
  sourceTitle: string,
  rawQuery: string,
): boolean {
  const q = normalizeCharacterQuery(rawQuery);
  if (!q) return true;

  const aliased = ANIME_CHARACTER_ALIASES[q];
  const candidateQueries = aliased ? [q, normalizeCharacterQuery(aliased)] : [q];

  const normName = normalizeCharacterQuery(name);
  const normSource = normalizeCharacterQuery(sourceTitle);
  const nameTokens = normName.split(" ").filter((t) => t.length >= 2);

  for (const cq of candidateQueries) {
    if (!cq) continue;
    if (normName.includes(cq) || normSource.includes(cq)) {
      return true;
    }
    const qTokens = cq.split(" ").filter((t) => t.length >= 2);
    if (
      qTokens.length > 0 &&
      qTokens.every((qt) =>
        nameTokens.some((nt) => nt.startsWith(qt) || (nt.length >= 3 && qt.startsWith(nt))),
      )
    ) {
      return true;
    }
  }
  return false;
}

export function selectPartnerFromList(
  partners: readonly NpcPartnerEntry[],
  query?: string,
): NpcPartnerEntry | null {
  if (partners.length === 0) return null;
  const trimmed = (query ?? "").trim();
  if (!trimmed) return partners[0] ?? null;
  if (/^\d+$/.test(trimmed)) {
    const idx = Number.parseInt(trimmed, 10) - 1;
    return partners[idx] ?? null;
  }

  const exactNorm = normalizeCharacterQuery(trimmed);
  return (
    partners.find((p) => normalizeCharacterQuery(p.name) === exactNorm) ??
    partners.find((p) => normalizeCharacterQuery(p.name).includes(exactNorm)) ??
    partners.find((p) => matchesNpcQuery(p.name, p.sourceTitle, trimmed)) ??
    null
  );
}
