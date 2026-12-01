import type { CommandDefinition } from "../../types/command";
import { checksAndOracleCommands } from "./fun/checksAndOracle.command";
import { coupleCommands } from "./fun/couple.command";
import { textTransformCommands } from "./fun/textTransform.command";

export const funCommands: CommandDefinition[] = [
  ...checksAndOracleCommands,
  ...coupleCommands,
  ...textTransformCommands,
];
