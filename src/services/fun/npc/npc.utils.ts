import type { GroupNpcClaimEntry } from "./npc.types";
import { type NpcCharacterGender, type NpcPartnerRelation, type NpcPartnerEntry } from "../../rpg/rpgState";
import { normalizeUserJid } from "../../../utils/jid";
import { type Prisma } from "@prisma/client";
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

export function selectPartnerFromList(
  partners: readonly NpcPartnerEntry[],
  query?: string,
): NpcPartnerEntry | null {
  if (partners.length === 0) return null;
  const q = (query ?? "").trim().toLowerCase();
  if (!q) return partners[0] ?? null;
  if (/^\d+$/.test(q)) {
    const idx = Number.parseInt(q, 10) - 1;
    return partners[idx] ?? null;
  }
  return (
    partners.find((p) => p.name.toLowerCase() === q) ??
    partners.find((p) => p.name.toLowerCase().includes(q)) ??
    partners.find((p) => p.sourceTitle.toLowerCase().includes(q)) ??
    null
  );
}
