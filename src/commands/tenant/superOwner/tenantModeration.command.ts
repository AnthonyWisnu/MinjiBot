import type { TenantGroup } from "@prisma/client";

import { superOwnerTenantService } from "../../../services/tenant/superOwnerTenant.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatDateId, formatNullableText } from "../../../utils/format";
import { ensureSuperOwner, formatTenantCommandError } from "./superOwnerTenantContext";

async function updateBlockedTenantFromCommand(
  context: CommandContext,
  blocked: boolean,
): Promise<TenantGroup | null> {
  const [tenantCode] = context.args;
  if (!tenantCode) {
    await context.reply(
      blocked
        ? "Format command salah.\nGunakan: .blocktenant <kode>"
        : "Format command salah.\nGunakan: .unblocktenant <kode>",
    );
    return null;
  }

  return blocked
    ? superOwnerTenantService.blockTenant(tenantCode, context.senderUserJid)
    : superOwnerTenantService.unblockTenant(tenantCode, context.senderUserJid);
}

async function handleExtendTenant(context: CommandContext): Promise<void> {
  try {
    if (!(await ensureSuperOwner(context))) return;

    const [tenantCode, durationText] = context.args;
    if (!tenantCode || !durationText) {
      await context.reply("Format command salah.\nGunakan: .extendtenant <kode> <durasi>");
      return;
    }

    const tenantGroup = await superOwnerTenantService.extendTenant(
      tenantCode,
      durationText,
      context.senderUserJid,
    );

    await context.reply(
      `Tenant berhasil diperpanjang.\n\nGrup: ${formatNullableText(tenantGroup.name)}\nKode: ${tenantGroup.tenantCode}\nMasa aktif sampai: ${formatDateId(tenantGroup.expiresAt)}`,
    );
  } catch (error: unknown) {
    await context.reply(formatTenantCommandError(error));
  }
}

async function handleSetTenantExpire(context: CommandContext): Promise<void> {
  if (!(await ensureSuperOwner(context))) return;

  const [tenantCode, dateText] = context.args;
  if (!tenantCode || !dateText) {
    await context.reply("Format command salah.\nGunakan: .settenantexpire <kode> <YYYY-MM-DD>");
    return;
  }

  const tenantGroup = await superOwnerTenantService.setTenantExpire(
    tenantCode,
    dateText,
    context.senderUserJid,
  );

  await context.reply(
    `Masa aktif tenant berhasil diatur.\n\nGrup: ${formatNullableText(tenantGroup.name)}\nKode: ${tenantGroup.tenantCode}\nMasa aktif sampai: ${formatDateId(tenantGroup.expiresAt)}`,
  );
}

async function handleBlockToggle(context: CommandContext, blocked: boolean): Promise<void> {
  try {
    if (!(await ensureSuperOwner(context))) return;

    const tenantGroup = await updateBlockedTenantFromCommand(context, blocked);
    if (!tenantGroup) return;

    const actionText = blocked ? "diblokir" : "dibuka blokirnya";
    await context.reply(
      `Tenant berhasil ${actionText}.\n\nGrup: ${formatNullableText(tenantGroup.name)}\nKode: ${tenantGroup.tenantCode}`,
    );
  } catch (error: unknown) {
    await context.reply(formatTenantCommandError(error));
  }
}

async function handleRemoveTenant(context: CommandContext): Promise<void> {
  if (!(await ensureSuperOwner(context))) return;

  const [tenantCode] = context.args;
  if (!tenantCode) {
    await context.reply("Format command salah.\nGunakan: .removetenant <kode>");
    return;
  }

  const tenantGroup = await superOwnerTenantService.removeTenant(
    tenantCode,
    context.senderUserJid,
  );
  await context.reply(
    `Tenant berhasil dihapus dari manajemen.\n\nGrup: ${formatNullableText(tenantGroup.name)}\nKode: ${tenantGroup.tenantCode}`,
  );
}

export const tenantModerationCommands: CommandDefinition[] = [
  { name: "extendtenant", execute: handleExtendTenant },
  { name: "settenantexpire", execute: handleSetTenantExpire },
  { name: "blocktenant", execute: (ctx) => handleBlockToggle(ctx, true) },
  { name: "unblocktenant", execute: (ctx) => handleBlockToggle(ctx, false) },
  { name: "removetenant", execute: handleRemoveTenant },
];
