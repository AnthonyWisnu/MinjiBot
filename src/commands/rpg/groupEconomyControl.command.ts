import type { CommandDefinition } from "../../types/command";
import { handleEkonomiGrup } from "./groupEconomy/report";
import { handleTemaProfil } from "./groupEconomy/profileTheme";
import { handleEventXp } from "./groupEconomy/xpEvent";
import { handleFlashEvent } from "./groupEconomy/flashEvent";

export { canManageGroupEconomyControl } from "./groupEconomy/groupEconomyContext";

export const groupEconomyControlCommands: CommandDefinition[] = [
  { name: "ekonomigrup", aliases: ["inflasi", "ekonomi"], execute: handleEkonomiGrup },
  { name: "temaprofil", aliases: ["tema", "theme", "belitema"], execute: handleTemaProfil },
  { name: "eventxp", aliases: ["doublexp", "happyhour", "xpevent"], execute: handleEventXp },
  { name: "flashevent", aliases: ["cuacagrup", "cuacarpg", "eventcuaca"], execute: handleFlashEvent },
];
