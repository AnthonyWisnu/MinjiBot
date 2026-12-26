import type { TenantAdmin, TenantGroup } from "@prisma/client";

import { tenantAdminService } from "../../services/tenant/tenantAdmin.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { formatNullableText } from "../../utils/format";
import { formatUserSafeError } from "../../utils/userSafeError";

export const tenantAdminCommands: CommandDefinition[] = [
  {
    name: "addtenantadmin",
    execute: handleAddTenantAdmin,
  },
  {
    name: "removetenantadmin",
    execute: handleRemoveTenantAdmin,
  },
  {
    name: "listtenantadmin",
    execute: handleListTenantAdmin,
  },
];

async function handleAddTenantAdmin(context: CommandContext): Promise<void> {
  try {
    const result = await tenantAdminService.addTenantAdmin(context);

    await context.reply(
      [
        "*[ TENANT ADMIN DITAMBAHKAN ]*",
        `Grup: ${formatNullableText(result.tenantGroup.name)}`,
        `Admin: ${result.adminJid}`,
      ].join("\n"),
    );
  } catch (error: unknown) {
    context.markFailed?.("error");
    await context.reply(formatTenantAdminError(error));
  }
}

async function handleRemoveTenantAdmin(context: CommandContext): Promise<void> {
  try {
    const result = await tenantAdminService.removeTenantAdmin(context);
    if (!result) {
      context.markFailed?.("rejected");
      await context.reply("User tersebut bukan tenant admin.");
      return;
    }

    await context.reply(
      [
        "*[ TENANT ADMIN DIHAPUS ]*",
        `Grup: ${formatNullableText(result.tenantGroup.name)}`,
        `Admin: ${result.adminJid}`,
      ].join("\n"),
    );
  } catch (error: unknown) {
    context.markFailed?.("error");
    await context.reply(formatTenantAdminError(error));
  }
}

async function handleListTenantAdmin(context: CommandContext): Promise<void> {
  try {
    const result = await tenantAdminService.listTenantAdmins(context);
    if (result.admins.length === 0) {
      await context.reply("Belum ada tenant admin di grup ini.");
      return;
    }

    await context.reply(formatTenantAdminList(result.tenantGroup, result.admins));
  } catch (error: unknown) {
    context.markFailed?.("error");
    await context.reply(formatTenantAdminError(error));
  }
}

function formatTenantAdminList(tenantGroup: TenantGroup, admins: TenantAdmin[]): string {
  const lines = [
    "*[ DAFTAR TENANT ADMIN ]*",
    `Grup: ${formatNullableText(tenantGroup.name)}`,
    `Kode: ${tenantGroup.tenantCode}`,
    "",
  ];

  admins.forEach((admin, index) => {
    lines.push(`${String(index + 1)}. ${admin.userJid}`);
  });

  return lines.join("\n");
}

function formatTenantAdminError(error: unknown): string {
  return formatUserSafeError(error, "Command tenant admin gagal diproses.");
}
