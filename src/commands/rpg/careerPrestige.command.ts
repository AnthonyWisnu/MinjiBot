import type { CommandDefinition } from "../../types/command";
import { careerJobCommands } from "./career/careerJob.command";
import { insuranceAndReleaseCommands } from "./career/insuranceAndRelease.command";
import { loanCommands } from "./career/loan.command";
import { prestigeAndRebirthCommands } from "./career/prestigeAndRebirth.command";
import { startupCommands } from "./career/startup.command";
import { wealthFlexCommands } from "./career/wealthFlex.command";

export const careerPrestigeCommands: CommandDefinition[] = [
  ...careerJobCommands,
  ...startupCommands,
  ...loanCommands,
  ...insuranceAndReleaseCommands,
  ...prestigeAndRebirthCommands,
  ...wealthFlexCommands,
];
