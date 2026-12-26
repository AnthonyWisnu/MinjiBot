import type { CommandContext } from "../../../types/command";
import { formatUserSafeError } from "../../../utils/userSafeError";

export async function ensureSuperOwner(context: CommandContext): Promise<boolean> {
  if (context.role === "SUPER_OWNER") {
    return true;
  }

  await context.reply("Perintah ini hanya dapat digunakan oleh Pemilik Bot.");
  return false;
}

export function formatTenantCommandError(error: unknown): string {
  return formatUserSafeError(error, "Perintah pengelolaan grup gagal diproses. Silakan coba lagi.");
}
