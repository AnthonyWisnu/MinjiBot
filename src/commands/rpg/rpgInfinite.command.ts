import type { CommandDefinition } from "../../types/command";
import { alchemyAndCrateCommands } from "./infinite/alchemyAndCrate.command";
import { bossAndPvpCommands } from "./infinite/bossAndPvp.command";
import { businessCommands } from "./infinite/business.command";
import { endgameUtilityCommands } from "./infinite/endgameUtility.command";
import { forgeCommands } from "./infinite/forge.command";
import { gatheringCraftCommands } from "./infinite/gatheringCraft.command";
import { inventoryPetViewCommands } from "./infinite/inventoryPetView.command";
import { petCareEvoCommands } from "./infinite/petCareEvo.command";
import { petExpeditionCommands } from "./infinite/petExpedition.command";
import { shopCommands } from "./infinite/shop.command";

export const rpgInfiniteCommands: CommandDefinition[] = [
  ...inventoryPetViewCommands,
  ...petCareEvoCommands,
  ...petExpeditionCommands,
  ...gatheringCraftCommands,
  ...alchemyAndCrateCommands,
  ...shopCommands,
  ...forgeCommands,
  ...bossAndPvpCommands,
  ...businessCommands,
  ...endgameUtilityCommands,
];
