import { tenantOwnerTransferService } from "../../services/tenant/tenantOwnerTransfer.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { uiHeader } from "../../utils/mobileUi";
import { formatUserSafeError } from "../../utils/userSafeError";

function mentionTag(jid: string | null): string {
  if (!jid) return "-";
  return `@${jid.split("@")[0] ?? jid}`;
}

export const transferOwnerCommands: CommandDefinition[] = [
  {
    name: "transferowner",
    execute: handleTransferOwner,
  },
];

async function handleTransferOwner(context: CommandContext): Promise<void> {
  try {
    const result = await tenantOwnerTransferService.transferOwner(context);
    const mentions = [result.oldOwnerJid, result.newOwnerJid].filter(
      (j): j is string => Boolean(j),
    );

    await context.reply(
      [
        uiHeader("PEMILIK GRUP DIPINDAHKAN"),
        `Pemilik Lama: ${mentionTag(result.oldOwnerJid)}`,
        `Pemilik Baru: ${mentionTag(result.newOwnerJid)}`,
      ].join("\n"),
      { mentions },
    );
  } catch (error: unknown) {
    context.markFailed?.("error");
    await context.reply(formatUserSafeError(error, "Pemindahan kepemilikan grup gagal diproses."));
  }
}
