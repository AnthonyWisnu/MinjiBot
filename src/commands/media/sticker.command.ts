import type { CommandDefinition } from "../../types/command";
import {
  handleSoundSticker,
  handleSticker,
  stickerCoreCommands,
} from "./sticker/stickerCore.command";
import { stickerTransformCommands } from "./sticker/stickerTransform.command";

export { handleSoundSticker, handleSticker };

export const stickerCommands: CommandDefinition[] = [
  ...stickerCoreCommands,
  ...stickerTransformCommands,
];
