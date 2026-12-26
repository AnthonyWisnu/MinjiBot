import { logger } from "../../../config/logger";
import { AppUserError } from "../../../errors/appUserError";
import type { CommandContext } from "../../../types/command";
import { downloadBoundedMediaBuffer } from "../../../utils/boundedMediaDownload";
import { isMediaCommandAllowed } from "../../../utils/dmAccess";
import type { MediaTarget } from "../../../utils/mediaTarget";

export const BYTES_PER_MB = 1024 * 1024;
const MAX_MAKER_INPUT_MB = 25;

export async function ensureLightMakerAllowed(context: CommandContext): Promise<boolean> {
  if (!(await isMediaCommandAllowed(context))) {
    context.markFailed?.("rejected");
    await context.reply(
      "Fitur ini hanya tersedia di grup aktif atau chat pribadi anggota grup aktif.",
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
    throw new AppUserError(`Ukuran media terlalu besar (maksimal ${String(MAX_MAKER_INPUT_MB)} MB).`);
  }
  const buffer = await downloadBoundedMediaBuffer(
    target.message,
    MAX_MAKER_INPUT_MB * BYTES_PER_MB,
    {
      logger: logger.child({ module: moduleName }),
      reuploadRequest: context.socket.updateMediaMessage,
      errorMessage: `Ukuran media terlalu besar (maksimal ${String(MAX_MAKER_INPUT_MB)} MB).`,
    },
  );
  if (buffer.byteLength > MAX_MAKER_INPUT_MB * BYTES_PER_MB) {
    throw new AppUserError(`Ukuran media terlalu besar (maksimal ${String(MAX_MAKER_INPUT_MB)} MB).`);
  }
  return buffer;
}
