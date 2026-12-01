import {
  MAX_NPC_PARTNER_SLOTS,
  type NpcPartnerRelation,
  type NpcCharacterKind,
  type NpcCharacterGender,
  type NpcRomanceState,
} from "./rpgState.types";

export function readRpgNpcRomance(obj: Record<string, unknown>) {
  const npcRomance: NpcRomanceState = {
    maxSlots: 1,
    primaryKey: null,
    partners: [],
    pendingTicket: null,
  };
  if (obj.npcRomance && typeof obj.npcRomance === "object" && !Array.isArray(obj.npcRomance)) {
    const rawNpc = obj.npcRomance as Record<string, unknown>;
    if (
      typeof rawNpc.maxSlots === "number" &&
      Number.isInteger(rawNpc.maxSlots) &&
      rawNpc.maxSlots >= 1
    ) {
      npcRomance.maxSlots = Math.min(MAX_NPC_PARTNER_SLOTS, rawNpc.maxSlots);
    }
    if (Array.isArray(rawNpc.partners)) {
      const seenKeys = new Set<string>();
      for (const item of rawNpc.partners) {
        if (npcRomance.partners.length >= MAX_NPC_PARTNER_SLOTS) break;
        if (!item || typeof item !== "object" || Array.isArray(item)) continue;
        const p = item as Record<string, unknown>;
        if (
          typeof p.characterKey !== "string" ||
          p.characterKey.trim().length === 0 ||
          typeof p.name !== "string" ||
          p.name.trim().length === 0 ||
          seenKeys.has(p.characterKey)
        ) {
          continue;
        }
        seenKeys.add(p.characterKey);
        const kind: NpcCharacterKind = p.kind === "game" ? "game" : "anime";
        const gender: NpcCharacterGender =
          p.gender === "female" || p.gender === "male" ? p.gender : "other";
        const relation: NpcPartnerRelation =
          p.relation === "istri" ||
          p.relation === "suami" ||
          p.relation === "pasangan" ||
          p.relation === "pacar"
            ? p.relation
            : "pacar";
        npcRomance.partners.push({
          characterKey: p.characterKey.trim().slice(0, 80),
          name: p.name.trim().slice(0, 64),
          sourceTitle:
            typeof p.sourceTitle === "string" && p.sourceTitle.trim().length > 0
              ? p.sourceTitle.trim().slice(0, 80)
              : kind === "game"
                ? "Game"
                : "Anime",
          kind,
          gender,
          relation,
          affectionLevel:
            typeof p.affectionLevel === "number" &&
            Number.isInteger(p.affectionLevel) &&
            p.affectionLevel >= 1
              ? Math.min(10, p.affectionLevel)
              : 1,
          affectionExp:
            typeof p.affectionExp === "number" &&
            Number.isFinite(p.affectionExp) &&
            p.affectionExp >= 0
              ? Math.floor(p.affectionExp)
              : 0,
          startedAt:
            typeof p.startedAt === "number" && Number.isFinite(p.startedAt) && p.startedAt > 0
              ? Math.floor(p.startedAt)
              : 0,
          marriedAt:
            typeof p.marriedAt === "number" && Number.isFinite(p.marriedAt) && p.marriedAt > 0
              ? Math.floor(p.marriedAt)
              : 0,
          lastDateAt:
            typeof p.lastDateAt === "number" && Number.isFinite(p.lastDateAt) && p.lastDateAt > 0
              ? Math.floor(p.lastDateAt)
              : 0,
          imageUrl:
            typeof p.imageUrl === "string" && p.imageUrl.trim().length > 0
              ? p.imageUrl.trim().slice(0, 300)
              : null,
        });
      }
    }
    if (
      typeof rawNpc.primaryKey === "string" &&
      npcRomance.partners.some((p) => p.characterKey === rawNpc.primaryKey)
    ) {
      npcRomance.primaryKey = rawNpc.primaryKey;
    } else {
      npcRomance.primaryKey = npcRomance.partners[0]?.characterKey ?? null;
    }

    if (
      rawNpc.pendingTicket &&
      typeof rawNpc.pendingTicket === "object" &&
      !Array.isArray(rawNpc.pendingTicket)
    ) {
      const t = rawNpc.pendingTicket as Record<string, unknown>;
      if (
        typeof t.characterKey === "string" &&
        t.characterKey.trim().length > 0 &&
        typeof t.name === "string" &&
        t.name.trim().length > 0 &&
        typeof t.score === "number" &&
        Number.isFinite(t.score) &&
        typeof t.rolledAt === "number" &&
        Number.isFinite(t.rolledAt) &&
        typeof t.expiresAt === "number" &&
        Number.isFinite(t.expiresAt)
      ) {
        const kind: NpcCharacterKind = t.kind === "game" ? "game" : "anime";
        const gender: NpcCharacterGender =
          t.gender === "female" || t.gender === "male" ? t.gender : "other";
        npcRomance.pendingTicket = {
          characterKey: t.characterKey.trim().slice(0, 80),
          name: t.name.trim().slice(0, 64),
          sourceTitle:
            typeof t.sourceTitle === "string" && t.sourceTitle.trim().length > 0
              ? t.sourceTitle.trim().slice(0, 80)
              : kind === "game"
                ? "Game"
                : "Anime",
          kind,
          gender,
          score: Math.max(1, Math.min(100, Math.floor(t.score))),
          rolledAt: Math.floor(t.rolledAt),
          expiresAt: Math.floor(t.expiresAt),
          imageUrl:
            typeof t.imageUrl === "string" && t.imageUrl.trim().length > 0
              ? t.imageUrl.trim().slice(0, 300)
              : null,
        };
      }
    }
  }

  return { npcRomance };
}
