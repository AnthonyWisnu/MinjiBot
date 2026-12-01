import type { CommandDefinition } from "../../types/command";
import { handleAttack } from "./teamWar/attack.handler";
import { handleWar } from "./teamWar/war.handler";

export const teamWarCommands: CommandDefinition[] = [
  {
    name: "war",
    execute: handleWar,
  },
  {
    name: "attack",
    execute: handleAttack,
  },
];
