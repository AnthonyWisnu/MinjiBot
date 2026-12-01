import type { CommandDefinition } from "../../types/command";
import { analyticsCommands } from "./politics/analytics.command";
import { clanWarCommands } from "./politics/clanWar.command";
import { electionCommands } from "./politics/election.command";
import { ledgerAndFameCommands } from "./politics/ledgerAndFame.command";
import { presidencyBudgetCommands } from "./politics/presidencyBudget.command";

export const politicsClanAnalyticsCommands: CommandDefinition[] = [
  ...electionCommands,
  ...presidencyBudgetCommands,
  ...clanWarCommands,
  ...analyticsCommands,
  ...ledgerAndFameCommands,
];
