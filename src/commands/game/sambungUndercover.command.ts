import type { CommandDefinition } from "../../types/command";
import { handleSambungKata } from "./sambungUndercover/sambungKata.handler";
import { handleUndercover } from "./sambungUndercover/undercover.handler";

export const sambungUndercoverCommands: CommandDefinition[] = [
  { name: "sambungkata", execute: handleSambungKata },
  { name: "undercover", aliases: ["uc"], execute: handleUndercover },
];
