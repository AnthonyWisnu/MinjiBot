import { DungeonEligibility } from "./interaction/dungeonEligibility";

export { ATTACK_COOLDOWN_MS } from "./cooldownCatalog";
export { BUSINESS_COOLDOWN_MS } from "./cooldownCatalog";
export { DUNGEON_COOLDOWN_MS } from "./cooldownCatalog";
export { BUSINESS_CAPITAL_PER_PERSON } from "./interaction/interaction.constants";
export type { GroupBusinessResult, DungeonLobby, DungeonRunResult, AttackPlayerResult } from "./interaction/interaction.types";

export class RpgGroupInteractionService extends DungeonEligibility {}

export const rpgGroupInteractionService = new RpgGroupInteractionService();
