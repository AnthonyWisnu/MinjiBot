import type { CommandDefinition } from "../../types/command";
import { nativeContactLocationCommands } from "./native/nativeContactLocation.command";
import { nativeGroupSettingsCommands } from "./native/nativeGroupSettings.command";
import { nativeMessageCommands } from "./native/nativeMessage.command";

export const baileysNativeCommands: CommandDefinition[] = [
  ...nativeMessageCommands,
  ...nativeContactLocationCommands,
  ...nativeGroupSettingsCommands,
];
