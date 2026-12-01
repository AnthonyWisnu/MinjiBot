import { NpcManagement } from "./npc/npcManagement";
export { NPC_DATE_COOLDOWN_MS, NPC_ROLL_COOLDOWN_MS } from "../rpg/cooldownCatalog";
export * from "./npc/npc.constants";
export * from "./npc/npc.types";
export { formatNpcRelationLabel } from "./npc/npc.utils";
export class NpcRomanceService extends NpcManagement {}
export const npcRomanceService = new NpcRomanceService();
