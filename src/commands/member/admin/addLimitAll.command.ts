import { TenantStatus, type TenantGroup } from "@prisma/client";

import { memberAdminService } from "../../../services/member/memberAdmin.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { InvalidAmountError } from "../../../types/memberEconomy";
import { uiUsage } from "../../../utils/mobileUi";
import { formatAddLimitAllReply } from "./admin.formatter";
import { isSuperOwner } from "./adminContext";

export interface HandleAddLimitAllDeps {
  tenantGroupRepo?: {
    findByTenantCode: (code: string) => Promise<TenantGroup | null>;
    findByGroupJid: (jid: string) => Promise<TenantGroup | null>;
  };
  tenantAdminRepo?: unknown;
  adminService?: typeof memberAdminService;
}

function parseAddLimitAllArgs(context: CommandContext): {
  tenantCode: string | null;
  amountStr: string;
} | null {
  if (!context.isGroup) {
    if (context.args.length < 2) return null;
    return {
      tenantCode: (context.args[0] ?? "").trim().toUpperCase(),
      amountStr: (context.args[1] ?? "").trim(),
    };
  }
  if (context.args.length === 1) {
    return { tenantCode: null, amountStr: (context.args[0] ?? "").trim() };
  }
  if (context.args.length >= 2) {
    return {
      tenantCode: (context.args[0] ?? "").trim().toUpperCase(),
      amountStr: (context.args[1] ?? "").trim(),
    };
  }
  return null;
}

export async function handleAddLimitAll(
  context: CommandContext,
  deps: HandleAddLimitAllDeps = {},
): Promise<void> {
  const adminService = deps.adminService ?? memberAdminService;
  if (!isSuperOwner(context)) {
    await context.reply("Perintah ini hanya bisa digunakan oleh Pemilik Bot.");
    return;
  }

  const parsedArgs = parseAddLimitAllArgs(context);
  if (!parsedArgs) {
    await context.reply(
      context.isGroup
        ? uiUsage("TAMBAH LIMIT MASSAL", ".addlimitall [kode grup] <jumlah>", [
            ".addlimitall 10",
            ".addlimitall ABC 10",
          ])
        : uiUsage("TAMBAH LIMIT MASSAL", ".addlimitall <kode grup> <jumlah>", [
            ".addlimitall ABC 10",
          ]),
    );
    return;
  }

  const { tenantCode, amountStr } = parsedArgs;
  if (!amountStr || !/^\d+$/.test(amountStr)) {
    await context.reply("Jumlah limit harus berupa bilangan bulat positif.");
    return;
  }

  const amount = parseInt(amountStr, 10);
  if (amount < 1 || amount > 100) {
    await context.reply("Jumlah limit harus antara 1 sampai 100.");
    return;
  }

  let targetTenant: TenantGroup | null = null;
  if (tenantCode) {
    targetTenant = deps.tenantGroupRepo
      ? await deps.tenantGroupRepo.findByTenantCode(tenantCode)
      : await adminService.resolveTargetTenant(tenantCode);
    if (!targetTenant) {
      await context.reply(`Tenant dengan kode "${tenantCode}" tidak ditemukan.`);
      return;
    }
  } else {
    targetTenant =
      context.tenantGroup ??
      (deps.tenantGroupRepo
        ? await deps.tenantGroupRepo.findByGroupJid(context.chatJid)
        : await adminService.resolveTargetTenant(context.chatJid));
    if (!targetTenant) {
      await context.reply("Grup ini belum terdaftar sebagai tenant.");
      return;
    }
  }

  if (targetTenant.status === TenantStatus.REMOVED) {
    await context.reply("Grup ini sudah dihapus dari sistem tenant.");
    return;
  }

  try {
    const result = await adminService.addLimitAll(
      targetTenant.groupJid,
      amount,
      context.senderUserJid,
    );
    if (result.affectedCount === 0) {
      await context.reply(
        `Grup ${targetTenant.name ? `"${targetTenant.name}"` : targetTenant.tenantCode} belum memiliki member aktif terdaftar.`,
      );
      return;
    }
    await context.reply(formatAddLimitAllReply(targetTenant, amount, result.affectedCount));
  } catch (error: unknown) {
    if (error instanceof InvalidAmountError) {
      await context.reply(error.message);
      return;
    }
    await context.reply("Gagal menambahkan limit ke semua member. Silakan coba lagi.");
  }
}

export const addLimitAllCommands: CommandDefinition[] = [
  {
    name: "addlimitall",
    aliases: ["givelimitall", "tambahlimitall"],
    execute: handleAddLimitAll,
  },
];
