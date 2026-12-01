import { superOwnerTenantService } from "../../../services/tenant/superOwnerTenant.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { normalizeUserJid } from "../../../utils/jid";
import {
  formatActivatedTenant,
  formatPendingGroups,
  formatTenantInfo,
  formatTenantList,
  getEmptyTenantListMessage,
  getTenantListTitle,
  parseTenantListFilter,
} from "./superOwnerTenant.formatter";
import { ensureSuperOwner, formatTenantCommandError } from "./superOwnerTenantContext";

async function handlePendingGroup(context: CommandContext): Promise<void> {
  if (!(await ensureSuperOwner(context))) return;

  const pendingGroups = await superOwnerTenantService.listPendingGroups();
  if (pendingGroups.length === 0) {
    await context.reply("Tidak ada grup yang menunggu persetujuan.");
    return;
  }

  await context.reply(formatPendingGroups(pendingGroups));
}

async function handleActivateTenant(context: CommandContext): Promise<void> {
  if (!(await ensureSuperOwner(context))) return;

  if (context.isGroup) {
    await context.reply("Command aktivasi tenant hanya dapat digunakan di private chat.");
    return;
  }

  const [selector, ownerNumber, durationText] = context.args;
  if (!selector || !ownerNumber || !durationText) {
    await context.reply(
      "Format command salah.\nGunakan: .activatetenant <nomorList/kode> <nomorOwner> <durasi>",
    );
    return;
  }

  const ownerJid = normalizeUserJid(ownerNumber);
  const result = await superOwnerTenantService.activateTenant({
    selector,
    ownerJid,
    durationText,
    actorJid: context.senderUserJid,
  });

  await context.reply(formatActivatedTenant(result.tenantGroup));
}

async function handleListTenant(context: CommandContext): Promise<void> {
  try {
    if (!(await ensureSuperOwner(context))) return;

    const filter = parseTenantListFilter(context.args[0]);
    const tenants = await superOwnerTenantService.listTenants(filter);
    if (tenants.length === 0) {
      await context.reply(getEmptyTenantListMessage(filter));
      return;
    }

    await context.reply(formatTenantList(tenants, getTenantListTitle(filter)));
  } catch (error: unknown) {
    await context.reply(formatTenantCommandError(error));
  }
}

async function handleTenantInfo(context: CommandContext): Promise<void> {
  try {
    if (!(await ensureSuperOwner(context))) return;

    const [tenantCode] = context.args;
    if (!tenantCode) {
      await context.reply("Format command salah.\nGunakan: .tenantinfo <kode>");
      return;
    }

    const result = await superOwnerTenantService.getTenantInfo(tenantCode);
    await context.reply(formatTenantInfo(result.tenantGroup));
  } catch (error: unknown) {
    await context.reply(formatTenantCommandError(error));
  }
}

export const tenantLifecycleCommands: CommandDefinition[] = [
  { name: "pendinggroup", execute: handlePendingGroup },
  { name: "activatetenant", execute: handleActivateTenant },
  { name: "listtenant", execute: handleListTenant },
  { name: "tenantinfo", aliases: ["tenantdetail"], execute: handleTenantInfo },
];
