import {
  MAX_NPC_PARTNER_SLOTS,
  type NpcPartnerEntry,
  type NpcRomanceState,
  type MemberRpgState,
} from "./rpgState.types";

export function withNpcRomance(state: MemberRpgState, npcRomance: NpcRomanceState): MemberRpgState {
  const partners = npcRomance.partners.slice(0, MAX_NPC_PARTNER_SLOTS).map((p) => ({ ...p }));
  const primaryKey =
    npcRomance.primaryKey && partners.some((p) => p.characterKey === npcRomance.primaryKey)
      ? npcRomance.primaryKey
      : (partners[0]?.characterKey ?? null);
  return {
    ...state,
    npcRomance: {
      maxSlots: Math.max(1, Math.min(MAX_NPC_PARTNER_SLOTS, Math.floor(npcRomance.maxSlots))),
      primaryKey,
      partners,
      pendingTicket: npcRomance.pendingTicket ? { ...npcRomance.pendingTicket } : null,
    },
  };
}

export function hasActiveNpcPartner(state: MemberRpgState): boolean {
  return state.npcRomance.partners.length > 0;
}

export function getPrimaryNpcPartner(state: MemberRpgState): NpcPartnerEntry | null {
  if (state.npcRomance.partners.length === 0) return null;
  if (state.npcRomance.primaryKey) {
    const found = state.npcRomance.partners.find(
      (p) => p.characterKey === state.npcRomance.primaryKey,
    );
    if (found) return found;
  }
  return state.npcRomance.partners[0] ?? null;
}
