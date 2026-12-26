import type { TenantGroup } from "@prisma/client";

import { tenantOwnerSessionService } from "../../services/tenant/tenantOwnerSession.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { formatDateId, formatNullableText } from "../../utils/format";
import { uiBoldField, uiField, uiHeader, uiUsage } from "../../utils/mobileUi";

export const tenantOwnerCommands: CommandDefinition[] = [
  {
    name: "mytenant",
    execute: handleMyTenant,
  },
  {
    name: "usetenant",
    execute: handleUseTenant,
  },
  {
    name: "currenttenant",
    execute: handleCurrentTenant,
  },
  {
    name: "cleartenant",
    execute: handleClearTenant,
  },
];

async function handleMyTenant(context: CommandContext): Promise<void> {
  if (!(await ensureTenantOwnerPrivate(context))) {
    return;
  }

  const tenants = await tenantOwnerSessionService.listOwnedTenants(context.senderUserJid);
  if (tenants.length === 0) {
    await context.reply("Kamu belum memiliki grup aktif terdaftar.");
    return;
  }

  await context.reply(formatOwnedTenants(tenants));
}

async function handleUseTenant(context: CommandContext): Promise<void> {
  if (!(await ensureTenantOwnerPrivate(context))) {
    return;
  }

  const [selector] = context.args;
  if (!selector) {
    await context.reply(uiUsage("PILIH GRUP AKTIF", ".usetenant <nomor/kode>", [".usetenant 1", ".usetenant GRP01"]));
    return;
  }

  const tenantGroup = await tenantOwnerSessionService.selectTenant(context.senderUserJid, selector);
  await context.reply(
    [
      uiHeader("GRUP AKTIF DIPILIH"),
      uiBoldField("Grup", formatNullableText(tenantGroup.name)),
      "Pengaturan berikutnya melalui chat pribadi akan berlaku untuk grup ini.",
    ].join("\n"),
  );
}

async function handleCurrentTenant(context: CommandContext): Promise<void> {
  if (!(await ensureTenantOwnerPrivate(context))) {
    return;
  }

  const currentTenant = await tenantOwnerSessionService.getCurrentTenant(context.senderUserJid);
  if (!currentTenant.tenantGroup) {
    await context.reply(
      currentTenant.expired
        ? "Sesi grup pilihanmu sudah berakhir. Ketik *.mytenant* lalu *.usetenant <nomor/kode>*."
        : "Belum ada grup aktif yang dipilih. Ketik *.mytenant* lalu *.usetenant <nomor/kode>*.",
    );
    return;
  }

  await context.reply(formatCurrentTenant(currentTenant.tenantGroup));
}

async function handleClearTenant(context: CommandContext): Promise<void> {
  if (!(await ensureTenantOwnerPrivate(context))) {
    return;
  }

  await tenantOwnerSessionService.clearCurrentTenant(context.senderUserJid);
  await context.reply("Pilihan grup aktif berhasil dibersihkan.");
}

async function ensureTenantOwnerPrivate(context: CommandContext): Promise<boolean> {
  if (context.isGroup) {
    await context.reply("Perintah ini hanya dapat digunakan di chat pribadi.");
    return false;
  }

  if (context.role === "TENANT_OWNER" || context.role === "SUPER_OWNER") {
    return true;
  }

  await context.reply("Perintah ini hanya dapat digunakan oleh Pemilik Grup.");
  return false;
}

function formatGroupStatus(status: TenantGroup["status"]): string {
  switch (status) {
    case "ACTIVE":
      return "Aktif";
    case "EXPIRED":
      return "Masa Aktif Habis";
    case "PENDING":
      return "Menunggu Aktivasi";
    case "BLOCKED":
      return "Diblokir";
    case "REMOVED":
      return "Dihapus";
  }
}

function formatOwnedTenants(tenants: TenantGroup[]): string {
  const lines = [uiHeader("DAFTAR GRUP KAMU"), ""];

  tenants.forEach((tenant, index) => {
    lines.push(`*${String(index + 1)}. ${formatNullableText(tenant.name)}*`);
    lines.push(`  Kode Grup: ${tenant.tenantCode}`);
    lines.push(`  Status: ${formatGroupStatus(tenant.status)}`);
    lines.push(`  Aktif sampai: ${formatDateId(tenant.expiresAt)}`);
    lines.push("");
  });

  return lines.join("\n").trim();
}

function formatCurrentTenant(tenant: TenantGroup): string {
  return [
    uiHeader("GRUP AKTIF TERPILIH"),
    uiBoldField("Grup", formatNullableText(tenant.name)),
    uiField("Kode Grup", tenant.tenantCode),
    uiField("Status", formatGroupStatus(tenant.status)),
    uiField("Aktif sampai", formatDateId(tenant.expiresAt)),
  ].join("\n");
}
