import { tenantOwnerTransferService } from "../../services/tenant/tenantOwnerTransfer.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { formatNullableText } from "../../utils/format";
import { formatUserSafeError } from "../../utils/userSafeError";

export const transferOwnerCommands: CommandDefinition[] = [
  {
    name: "transferowner",
    execute: handleTransferOwner,
  },
];

async function handleTransferOwner(context: CommandContext): Promise<void> {
  try {
    const result = await tenantOwnerTransferService.transferOwner(context);

    await context.reply(
      [
        "*[ TENANT OWNER DIPINDAHKAN ]*",
        `Owner lama: ${formatNullableText(result.oldOwnerJid)}`,
        `Owner baru: ${result.newOwnerJid}`,
      ].join("\n"),
    );
  } catch (error: unknown) {
    context.markFailed?.("error");
    await context.reply(formatUserSafeError(error, "Target owner baru tidak valid."));
  }
}
