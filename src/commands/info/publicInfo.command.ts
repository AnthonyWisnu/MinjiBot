import type { CommandDefinition } from "../../types/command";
import { bmkgCommands } from "./public/bmkg.command";
import { bmkgExtrasCommands } from "./public/bmkgExtras.command";
import { devAndDomainCommands } from "./public/devAndDomain.command";
import { geoAndLangCommands } from "./public/geoAndLang.command";
import { weatherWikiCommands } from "./public/weatherWiki.command";

export const publicInfoCommands: CommandDefinition[] = [
  ...bmkgCommands,
  ...bmkgExtrasCommands,
  ...weatherWikiCommands,
  ...geoAndLangCommands,
  ...devAndDomainCommands,
];
