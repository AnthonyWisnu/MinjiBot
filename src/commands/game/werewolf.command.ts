import type { CommandDefinition } from "../../types/command";
import { formatUserSafeError } from "../../utils/userSafeError";
import { handleGroupWerewolf } from "./werewolf/werewolfGroup";
import { handlePrivateWerewolf } from "./werewolf/werewolfPrivate";

export const werewolfCommands: CommandDefinition[] = [
  {
    name: "werewolf",
    aliases: ["ww"],
    execute: async (context) => {
      try {
        if (!context.isGroup) {
          await handlePrivateWerewolf(context);
          return;
        }
        await handleGroupWerewolf(context);
      } catch (error: unknown) {
        await context.reply(formatUserSafeError(error, "Gagal memproses perintah Werewolf."));
      }
    },
  },
];
