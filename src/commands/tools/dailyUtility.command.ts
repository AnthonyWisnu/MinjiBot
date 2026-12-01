import type { CommandDefinition } from "../../types/command";
import { cryptoAndColorCommands } from "./daily/cryptoAndColor.command";
import { encodingCommands } from "./daily/encoding.command";
import { financeHealthCommands } from "./daily/financeHealth.command";
import { infoLookupCommands } from "./daily/infoLookup.command";
import { randomTeamCommands } from "./daily/randomTeam.command";
import { textTransformCommands } from "./daily/textTransform.command";
import { timeAndUnitCommands } from "./daily/timeAndUnit.command";

export const dailyUtilityCommands: CommandDefinition[] = [
  ...infoLookupCommands,
  ...financeHealthCommands,
  ...randomTeamCommands,
  ...timeAndUnitCommands,
  ...textTransformCommands,
  ...encodingCommands,
  ...cryptoAndColorCommands,
];
