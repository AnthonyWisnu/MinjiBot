import type { CommandDefinition } from "../../types/command";
import { blackMarketCommands } from "./raid/blackMarket.command";
import { bountyCommands } from "./raid/bounty.command";
import { farmCommands } from "./raid/farm.command";
import { skillCommands } from "./raid/skill.command";
import { worldBossCommands } from "./raid/worldBoss.command";

export const raidFarmBuffBountyCommands: CommandDefinition[] = [
  ...worldBossCommands,
  ...skillCommands,
  ...farmCommands,
  ...blackMarketCommands,
  ...bountyCommands,
];
