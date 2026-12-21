import type { TenantFeatureKey } from "../types/feature";
import { EXPANSION_POLITICS_AND_SOCIAL_COMMANDS } from "./catalog/expansionSocialCommands.catalog";
import { RPG_CORE_ECONOMY_AND_COMBAT_COMMANDS } from "./catalog/rpgCoreGameCommands.catalog";

const DOWNLOADER_COMMANDS = [
  "tt",
  "tiktok",
  "ig",
  "instagram",
  "igstory",
  "yt",
  "ytmp4",
  "ytv",
  "youtube",
  "x",
  "twt",
  "pin",
  "pinterest",
  "facebook",
  "fb",
  "threads",
  "gitclone",
  "play",
  "ytmp3",
  "yta",
  "lirik",
] as const;

const REMINDER_COMMANDS = ["remind", "remindall", "listreminder", "delreminder"] as const;
const TAGALL_COMMANDS = ["tagall", "hidetag"] as const;

const GAME_AND_RPG_COMMANDS = [
  ...RPG_CORE_ECONOMY_AND_COMBAT_COMMANDS,
  ...EXPANSION_POLITICS_AND_SOCIAL_COMMANDS,
] as const;

export const COMMAND_FEATURE_MAP = new Map<string, TenantFeatureKey>([
  ...DOWNLOADER_COMMANDS.map((cmd): [string, TenantFeatureKey] => [cmd, "downloader"]),
  ["hd", "hd"],
  ...REMINDER_COMMANDS.map((cmd): [string, TenantFeatureKey] => [cmd, "reminder"]),
  ...TAGALL_COMMANDS.map((cmd): [string, TenantFeatureKey] => [cmd, "tagall"]),
  ...GAME_AND_RPG_COMMANDS.map((cmd): [string, TenantFeatureKey] => [cmd, "game"]),
]);
