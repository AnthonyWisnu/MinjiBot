import type { CommandDefinition } from "../../types/command";
import { handleBid, handleLelang } from "./socialEconomy/auction.command";
import { handleGeng } from "./socialEconomy/clan.command";
import {
  handleBukuNikah,
  handleCerai,
  handleNikah,
  handleTerimaNikah,
  handleTolakNikah,
} from "./socialEconomy/marriage.command";
import { handleBeliGelar, handleGelar, handleHapusGelar } from "./socialEconomy/title.command";

export const socialEconomyCommands: CommandDefinition[] = [
  { name: "beligelar", execute: handleBeliGelar },
  { name: "gelar", execute: handleGelar },
  { name: "hapusgelar", execute: handleHapusGelar },
  { name: "nikah", execute: handleNikah },
  { name: "terimanikah", execute: handleTerimaNikah },
  { name: "tolaknikah", execute: handleTolakNikah },
  { name: "bukunikah", execute: handleBukuNikah },
  { name: "cerai", execute: handleCerai },
  { name: "geng", aliases: ["clan"], execute: handleGeng },
  { name: "lelang", execute: handleLelang },
  { name: "bid", execute: handleBid },
];
