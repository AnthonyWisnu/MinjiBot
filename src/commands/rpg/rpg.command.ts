import type { CommandDefinition } from "../../types/command";
import { cooldownStatusCommands } from "./core/cooldownStatus.command";
import { crimeAndPoliceCommands } from "./core/crimeAndPolice.command";
import { groupTreasuryCommands } from "./core/groupTreasury.command";
import { pvpAndCasinoCommands } from "./core/pvpAndCasino.command";
import { wealthTaxCommands } from "./core/wealthTax.command";
import { workAndJobsCommands } from "./core/workAndJobs.command";

export { handleTopWealthTax } from "./core/wealthTax.command";

export const rpgCommands: CommandDefinition[] = [
  ...workAndJobsCommands,
  ...crimeAndPoliceCommands,
  ...groupTreasuryCommands,
  ...wealthTaxCommands,
  ...pvpAndCasinoCommands,
  ...cooldownStatusCommands,
];
