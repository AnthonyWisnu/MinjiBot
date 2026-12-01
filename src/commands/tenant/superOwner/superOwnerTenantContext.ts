import type { CommandContext } from "../../../types/command";
import { formatUserSafeError } from "../../../utils/userSafeError";

export async function ensureSuperOwner(context: CommandContext): Promise<boolean> {
  if (context.role === "SUPER_OWNER") {
    return true;
  }

  await context.reply("Command ini hanya dapat digunakan oleh Super Owner.");
  return false;
}

export function formatTenantCommandError(error: unknown): string {
  return formatUserSafeError(error, "Command tenant gagal diproses. Silakan coba lagi.");
}
