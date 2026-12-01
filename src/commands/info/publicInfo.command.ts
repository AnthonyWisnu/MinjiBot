import type { CommandDefinition } from "../../types/command";
import { devAndDomainCommands } from "./public/devAndDomain.command";
import { geoAndLangCommands } from "./public/geoAndLang.command";
import { weatherWikiCommands } from "./public/weatherWiki.command";

export const publicInfoCommands: CommandDefinition[] = [
  ...weatherWikiCommands,
  ...geoAndLangCommands,
  ...devAndDomainCommands,
];
