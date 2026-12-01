import type { CommandDefinition } from "../../types/command";
import { pinAndGitDownloaderCommands } from "./downloader/pinAndGit.command";
import { shortVideoDownloaderCommands } from "./downloader/shortVideo.command";
import { socialMediaDownloaderCommands } from "./downloader/socialMedia.command";

export const downloaderCommands: CommandDefinition[] = [
  ...shortVideoDownloaderCommands,
  ...socialMediaDownloaderCommands,
  ...pinAndGitDownloaderCommands,
];
