import type { TenantGroup } from "@prisma/client";

import { AppUserError } from "../../../errors/appUserError";
import type { TenantListFilter } from "../../../services/tenant/superOwnerTenant.service";
import { formatDateId, formatNullableText } from "../../../utils/format";

export function parseTenantListFilter(value: string | undefined): TenantListFilter {
  if (!value) {
    return "visible";
  }

  const normalized = value.trim().toLowerCase();
  if (normalized === "all" || normalized === "removed") {
    return normalized;
  }

  throw new AppUserError("Format belum tepat.\nGunakan: *.listtenant [all|removed]*");
}

export function getTenantListTitle(filter: TenantListFilter): string {
  if (filter === "all") {
    return "[DAFTAR SEMUA TENANT]";
  }
  if (filter === "removed") {
    return "[DAFTAR TENANT REMOVED]";
  }
  return "[DAFTAR TENANT]";
}

export function getEmptyTenantListMessage(filter: TenantListFilter): string {
  if (filter === "removed") {
    return "Belum ada tenant removed.";
  }
  return "Belum ada tenant aktif/terdaftar.";
}

export function formatPendingGroups(groups: TenantGroup[]): string {
  const lines = ["[GRUP MENUNGGU PERSETUJUAN]", ""];

  groups.forEach((group, index) => {
    lines.push(`${String(index + 1)}. ${formatNullableText(group.name)}`);
    lines.push(`   Kode: ${group.tenantCode}`);
    lines.push("   Status: pending");
    lines.push("");
  });

  return lines.join("\n").trim();
}

export function formatTenantList(groups: TenantGroup[], title: string): string {
  const lines = [title, ""];

  groups.forEach((group, index) => {
    lines.push(`${String(index + 1)}. ${formatNullableText(group.name)}`);
    lines.push(`   Kode: ${group.tenantCode}`);
    lines.push(`   Status: ${group.status.toLowerCase()}`);
    lines.push(`   Owner: ${formatNullableText(group.ownerJid)}`);
    lines.push(`   Masa aktif sampai: ${formatDateId(group.expiresAt)}`);
    lines.push("");
  });

  return lines.join("\n").trim();
}

export function formatActivatedTenant(tenantGroup: TenantGroup): string {
  return [
    "Tenant berhasil diaktifkan.",
    "",
    `Grup: ${formatNullableText(tenantGroup.name)}`,
    `Kode: ${tenantGroup.tenantCode}`,
    `Tenant Owner: ${formatNullableText(tenantGroup.ownerJid)}`,
    `Masa aktif sampai: ${formatDateId(tenantGroup.expiresAt)}`,
  ].join("\n");
}

export function formatTenantInfo(tenantGroup: TenantGroup): string {
  return [
    "[INFO TENANT]",
    "",
    `Grup: ${formatNullableText(tenantGroup.name)}`,
    `Kode: ${tenantGroup.tenantCode}`,
    `Status: ${tenantGroup.status.toLowerCase()}`,
    `Diblokir: ${tenantGroup.isBlocked ? "ya" : "tidak"}`,
    `Tenant Owner: ${formatNullableText(tenantGroup.ownerJid)}`,
    `Masa aktif sampai: ${formatDateId(tenantGroup.expiresAt)}`,
  ].join("\n");
}
