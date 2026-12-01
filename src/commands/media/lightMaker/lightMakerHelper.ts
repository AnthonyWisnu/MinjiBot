import { downloadMediaMessage } from "@whiskeysockets/baileys";

import { logger } from "../../../config/logger";
import type { CommandContext } from "../../../types/command";
import { isMediaCommandAllowed } from "../../../utils/dmAccess";
import type { MediaTarget } from "../../../utils/mediaTarget";

export const BYTES_PER_MB = 1024 * 1024;
const MAX_MAKER_INPUT_MB = 25;

export async function ensureLightMakerAllowed(context: CommandContext): Promise<boolean> {
  if (!(await isMediaCommandAllowed(context))) {
    await context.reply(
      "Fitur ini hanya tersedia di grup tenant aktif atau private chat pengguna tenant aktif.",
    );
    return false;
  }
  return true;
}

export async function downloadLightMakerBuffer(
  context: CommandContext,
  target: MediaTarget,
  moduleName: string,
): Promise<Buffer> {
  if (target.fileLength && target.fileLength > MAX_MAKER_INPUT_MB * BYTES_PER_MB) {
    throw new Error(`Ukuran media terlalu besar (maksimal ${String(MAX_MAKER_INPUT_MB)} MB).`);
  }
  const buffer = await downloadMediaMessage(
    target.message,
    "buffer",
    {},
    {
      logger: logger.child({ module: moduleName }),
      reuploadRequest: context.socket.updateMediaMessage,
    },
  );
  if (buffer.byteLength > MAX_MAKER_INPUT_MB * BYTES_PER_MB) {
    throw new Error(`Ukuran media terlalu besar (maksimal ${String(MAX_MAKER_INPUT_MB)} MB).`);
  }
  return buffer;
}
