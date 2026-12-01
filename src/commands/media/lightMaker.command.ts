import type { CommandDefinition } from "../../types/command";
import { mediaMakerCommands } from "./lightMaker/mediaMaker.command";
import { textMakerCommands } from "./lightMaker/textMaker.command";

export const lightMakerCommands: CommandDefinition[] = [
  ...textMakerCommands,
  ...mediaMakerCommands,
];
