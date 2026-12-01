import type { CommandDefinition } from "../../types/command";
import { handleCekCocok, handleShip } from "./socialDrama/compatibility.command";
import {
  handleFaktaMember,
  handleRamalan,
  handleShio,
  handleWeton,
  handleZodiak,
} from "./socialDrama/fortune.command";
import {
  handleJodohGrup,
  handlePaling,
  handlePick,
  handleSiapa,
} from "./socialDrama/groupRadar.command";

export const socialDramaCommands: CommandDefinition[] = [
  { name: "siapa", execute: handleSiapa },
  { name: "paling", execute: handlePaling },
  { name: "pick", execute: handlePick },
  { name: "jodohgrup", execute: handleJodohGrup },
  { name: "cekcocok", execute: handleCekCocok },
  { name: "ship", execute: handleShip },
  { name: "fakta", execute: handleFaktaMember },
  { name: "ramalan", execute: handleRamalan },
  { name: "zodiak", execute: handleZodiak },
  { name: "shio", execute: handleShio },
  { name: "weton", execute: handleWeton },
];
