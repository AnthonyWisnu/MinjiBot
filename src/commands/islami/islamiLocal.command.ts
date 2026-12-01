import type { CommandDefinition } from "../../types/command";
import { storiesAndHijriCommands } from "./local/storiesAndHijri.command";
import { worshipGuidesCommands } from "./local/worshipGuides.command";

export const islamiLocalCommands: CommandDefinition[] = [
  ...worshipGuidesCommands,
  ...storiesAndHijriCommands,
];
