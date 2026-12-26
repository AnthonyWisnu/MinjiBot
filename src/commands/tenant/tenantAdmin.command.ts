import type { TenantAdmin, TenantGroup } from "@prisma/client";

import { tenantAdminService } from "../../services/tenant/tenantAdmin.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { formatNullableText } from "../../utils/format";
import { uiHeader } from "../../utils/mobileUi";
import { formatUserSafeError } from "../../utils/userSafeError";

function mentionTag(jid: string): string {
  return `@${jid.split("@")[0] ?? jid}`;
}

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
        uiHeader("ADMIN GRUP DITAMBAHKAN"),
        `Grup: *${formatNullableText(result.tenantGroup.name)}*`,
        `Admin: ${mentionTag(result.adminJid)}`,
      ].join("\n"),
      { mentions: [result.adminJid] },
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
      await context.reply("Anggota tersebut bukan admin pengelola bot di grup ini.");
      return;
    }

    await context.reply(
      [
        uiHeader("ADMIN GRUP DIHAPUS"),
        `Grup: *${formatNullableText(result.tenantGroup.name)}*`,
        `Admin: ${mentionTag(result.adminJid)}`,
      ].join("\n"),
      { mentions: [result.adminJid] },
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
      await context.reply("Belum ada admin pengelola bot di grup ini.");
      return;
    }

    await context.reply(formatTenantAdminList(result.tenantGroup, result.admins), {
      mentions: result.admins.map((a) => a.userJid),
    });
  } catch (error: unknown) {
    context.markFailed?.("error");
    await context.reply(formatTenantAdminError(error));
  }
}

function formatTenantAdminList(tenantGroup: TenantGroup, admins: TenantAdmin[]): string {
  const lines = [
    uiHeader("DAFTAR ADMIN GRUP"),
    `Grup: *${formatNullableText(tenantGroup.name)}*`,
    `Kode Grup: *${tenantGroup.tenantCode}*`,
    "",
  ];

  admins.forEach((admin, index) => {
    lines.push(`${String(index + 1)}. ${mentionTag(admin.userJid)}`);
  });

  return lines.join("\n");
}

function formatTenantAdminError(error: unknown): string {
  return formatUserSafeError(error, "Pengaturan admin grup gagal diproses.");
}
