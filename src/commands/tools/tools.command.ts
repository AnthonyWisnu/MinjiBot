import type { CommandDefinition } from "../../types/command";
import { attendanceCommands } from "./group/attendance.command";
import { creativeToolsCommands } from "./group/creativeTools.command";
import { groupInfoCommands } from "./group/groupInfo.command";
import { notesCommands } from "./group/notes.command";
import { votingAndPollCommands } from "./group/votingAndPoll.command";

export const groupToolCommands: CommandDefinition[] = [
  ...attendanceCommands,
  ...votingAndPollCommands,
  ...notesCommands,
  ...groupInfoCommands,
  ...creativeToolsCommands,
];
