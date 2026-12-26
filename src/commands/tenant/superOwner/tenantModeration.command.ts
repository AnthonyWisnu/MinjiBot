import type { TenantGroup } from "@prisma/client";

import { superOwnerTenantService } from "../../../services/tenant/superOwnerTenant.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatDateId, formatNullableText } from "../../../utils/format";
import { uiBoldField, uiField, uiHeader, uiUsage } from "../../../utils/mobileUi";
import { ensureSuperOwner, formatTenantCommandError } from "./superOwnerTenantContext";

async function updateBlockedTenantFromCommand(
  context: CommandContext,
  blocked: boolean,
): Promise<TenantGroup | null> {
  const [tenantCode] = context.args;
  if (!tenantCode) {
    await context.reply(
      blocked
        ? uiUsage("BLOKIR GRUP", ".blocktenant <kode>", [".blocktenant ABC123"])
        : uiUsage("BUKA BLOKIR GRUP", ".unblocktenant <kode>", [".unblocktenant ABC123"]),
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
      await context.reply(
        uiUsage("PERPANJANG SEWA", ".extendtenant <kode> <durasi>", [".extendtenant ABC123 30d"]),
      );
      return;
    }

    const tenantGroup = await superOwnerTenantService.extendTenant(
      tenantCode,
      durationText,
      context.senderUserJid,
    );

    await context.reply(
      [
        uiHeader("SEWA GRUP DIPERPANJANG"),
        uiBoldField("Grup", formatNullableText(tenantGroup.name)),
        uiField("Kode Grup", tenantGroup.tenantCode),
        uiBoldField("Masa Aktif", formatDateId(tenantGroup.expiresAt)),
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatTenantCommandError(error));
  }
}

async function handleSetTenantExpire(context: CommandContext): Promise<void> {
  if (!(await ensureSuperOwner(context))) return;

  const [tenantCode, dateText] = context.args;
  if (!tenantCode || !dateText) {
    await context.reply(
      uiUsage("ATUR EXPIRE GRUP", ".settenantexpire <kode> <YYYY-MM-DD>", [
        ".settenantexpire ABC123 2027-01-31",
      ]),
    );
    return;
  }

  const tenantGroup = await superOwnerTenantService.setTenantExpire(
    tenantCode,
    dateText,
    context.senderUserJid,
  );

  await context.reply(
    [
      uiHeader("MASA AKTIF DIPERBARUI"),
      uiBoldField("Grup", formatNullableText(tenantGroup.name)),
      uiField("Kode Grup", tenantGroup.tenantCode),
      uiBoldField("Masa Aktif", formatDateId(tenantGroup.expiresAt)),
    ].join("\n"),
  );
}

async function handleBlockToggle(context: CommandContext, blocked: boolean): Promise<void> {
  try {
    if (!(await ensureSuperOwner(context))) return;

    const tenantGroup = await updateBlockedTenantFromCommand(context, blocked);
    if (!tenantGroup) return;

    const title = blocked ? "GRUP DIBLOKIR" : "BLOKIR GRUP DIBUKA";
    await context.reply(
      [
        uiHeader(title),
        uiBoldField("Grup", formatNullableText(tenantGroup.name)),
        uiField("Kode Grup", tenantGroup.tenantCode),
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatTenantCommandError(error));
  }
}

async function handleRemoveTenant(context: CommandContext): Promise<void> {
  if (!(await ensureSuperOwner(context))) return;

  const [tenantCode] = context.args;
  if (!tenantCode) {
    await context.reply(uiUsage("HAPUS GRUP", ".removetenant <kode>", [".removetenant ABC123"]));
    return;
  }

  const tenantGroup = await superOwnerTenantService.removeTenant(
    tenantCode,
    context.senderUserJid,
  );
  await context.reply(
    [
      uiHeader("GRUP DIHAPUS"),
      uiBoldField("Grup", formatNullableText(tenantGroup.name)),
      uiField("Kode Grup", tenantGroup.tenantCode),
    ].join("\n"),
  );
}

export const tenantModerationCommands: CommandDefinition[] = [
  { name: "extendtenant", execute: handleExtendTenant },
  { name: "settenantexpire", execute: handleSetTenantExpire },
  { name: "blocktenant", execute: (ctx) => handleBlockToggle(ctx, true) },
  { name: "unblocktenant", execute: (ctx) => handleBlockToggle(ctx, false) },
  { name: "removetenant", execute: handleRemoveTenant },
];
