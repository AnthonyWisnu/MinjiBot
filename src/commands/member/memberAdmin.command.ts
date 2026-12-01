import type { CommandDefinition } from "../../types/command";
import {
  addLimitAllCommands,
  handleAddLimitAll,
  type HandleAddLimitAllDeps,
} from "./admin/addLimitAll.command";
import { assetAdminCommands } from "./admin/assetAdmin.command";
import { moneyAdminCommands } from "./admin/moneyAdmin.command";

export { handleAddLimitAll, type HandleAddLimitAllDeps };

export const memberAdminCommands: CommandDefinition[] = [
  ...assetAdminCommands,
  ...moneyAdminCommands,
  ...addLimitAllCommands,
];
