import type { CommandDefinition } from "../../types/command";
import { aniListCommands } from "./geek/aniList.command";
import { pokemonAndExtrasCommands } from "./geek/pokemonAndExtras.command";

export const geekNetworkCommands: CommandDefinition[] = [
  ...aniListCommands,
  ...pokemonAndExtrasCommands,
];
