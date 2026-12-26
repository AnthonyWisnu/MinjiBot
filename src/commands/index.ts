import { logger } from "../config/logger";
import type { CommandContext, CommandDefinition, CommandOutcome } from "../types/command";
import { formatUserSafeError } from "../utils/userSafeError";
import { buildAllCommands } from "./commandRegistry";

export class CommandRouter {
  private readonly commands = new Map<string, CommandDefinition>();

  constructor(definitions: CommandDefinition[]) {
    for (const definition of definitions) {
      this.register(definition);
    }
  }

  has(commandName: string): boolean {
    return this.commands.has(commandName.toLowerCase());
  }

  listCommandEntries(): { name: string; aliases: string[] }[] {
    const unique = new Map<string, CommandDefinition>();
    for (const def of this.commands.values()) {
      unique.set(def.name.toLowerCase(), def);
    }
    return Array.from(unique.values()).map((def) => ({
      name: def.name,
      aliases: def.aliases ? [...def.aliases] : [],
    }));
  }

  async handle(context: CommandContext): Promise<CommandOutcome> {
    const command = this.commands.get(context.commandName.toLowerCase());

    if (!command) {
      logger.debug(
        {
          commandName: context.commandName,
          chatJid: context.chatJid,
          senderJid: context.senderJid,
          isGroup: context.isGroup,
        },
        "Command tidak terdaftar",
      );
      return "rejected";
    }

    try {
      await command.execute(context);
      return context.outcome ?? "ok";
    } catch (error: unknown) {
      context.outcome = "error";
      logger.error(
        {
          error,
          commandName: context.commandName,
          chatJid: context.chatJid,
          senderJid: context.senderJid,
        },
        "Command gagal diproses",
      );

      await context.reply(formatUserSafeError(error, "Terjadi kendala saat memproses perintah."));
      return "error";
    }
  }

  private register(definition: CommandDefinition): void {
    const names = [definition.name, ...(definition.aliases ?? [])].map((name) =>
      name.toLowerCase(),
    );

    for (const name of names) {
      if (this.commands.has(name)) {
        throw new Error(`Command duplikat: ${name}`);
      }

      this.commands.set(name, definition);
    }
  }
}

const routerRef: { current?: CommandRouter } = {};

export const commandRouter = new CommandRouter(
  buildAllCommands({
    hasCommand: (cmd) => routerRef.current?.has(cmd) ?? false,
    listCommandEntries: () => routerRef.current?.listCommandEntries() ?? [],
  }),
);

routerRef.current = commandRouter;
