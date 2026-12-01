import type { CommandDefinition } from "../../types/command";
import { chatCommands } from "./subcommands/chat.command";
import { groupMemoryCommands } from "./subcommands/groupMemory.command";
import { socialPersonaCommands } from "./subcommands/socialPersona.command";
import { textPersonaCommands } from "./subcommands/textPersonas.command";
import { visionCommands } from "./subcommands/vision.command";

export const aiCommands: CommandDefinition[] = [
  ...chatCommands,
  ...groupMemoryCommands,
  ...visionCommands,
  ...socialPersonaCommands,
  ...textPersonaCommands,
];
