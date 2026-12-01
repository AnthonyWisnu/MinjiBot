import type { CommandDefinition } from "../../types/command";
import { handleKatalogGame, handleWaifuGrup } from "./npcRomance/catalog.command";
import { executeNpcCompatibilityRoll } from "./npcRomance/compatibility.command";
import { handlePutusNpc, handleWaifuku, handleWaifuSlot } from "./npcRomance/harem.command";
import { handleKencanNpc, handleNikahNpc, handleTembakNpc } from "./npcRomance/romanceActions.command";

export { executeNpcCompatibilityRoll } from "./npcRomance/compatibility.command";

export const npcRomanceCommands: CommandDefinition[] = [
  { name: "cocoknpc", aliases: ["shipnpc", "jodohnpc", "cekwaifu"], execute: (context) => executeNpcCompatibilityRoll(context) },
  { name: "tembaknpc", aliases: ["proposenpc", "lamarwaifu"], execute: handleTembakNpc },
  { name: "kencan", aliases: ["datenpc"], execute: handleKencanNpc },
  { name: "nikahnpc", aliases: ["lamarnpc", "marrynpc"], execute: handleNikahNpc },
  { name: "waifuku", aliases: ["pasangannpc", "husbandoku", "haremku"], execute: handleWaifuku },
  { name: "waifuslot", aliases: ["belislotwaifu", "tambahslotwaifu"], execute: handleWaifuSlot },
  { name: "putusnpc", aliases: ["cerainpc"], execute: handlePutusNpc },
  { name: "waifugrup", aliases: ["daftarwaifu", "listwaifu"], execute: handleWaifuGrup },
  { name: "kataloggame", aliases: ["listnpc", "daftarnpc"], execute: handleKatalogGame },
];
