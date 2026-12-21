import type { CommandDefinition } from "../../types/command";
import { bmkgCommands } from "./public/bmkg.command";
import { devAndDomainCommands } from "./public/devAndDomain.command";
import { geoAndLangCommands } from "./public/geoAndLang.command";
import { weatherWikiCommands } from "./public/weatherWiki.command";

export const publicInfoCommands: CommandDefinition[] = [
  ...bmkgCommands,
  ...weatherWikiCommands,
  ...geoAndLangCommands,
  ...devAndDomainCommands,
];
