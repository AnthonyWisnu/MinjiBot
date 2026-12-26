import type { TenantGroup } from "@prisma/client";

import { AppUserError } from "../../../errors/appUserError";
import type { TenantListFilter } from "../../../services/tenant/superOwnerTenant.service";
import { formatDateId, formatNullableText } from "../../../utils/format";
import { uiBoldField, uiField, uiHeader } from "../../../utils/mobileUi";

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
    return "DAFTAR SEMUA GRUP";
  }
  if (filter === "removed") {
    return "DAFTAR GRUP DIHAPUS";
  }
  return "DAFTAR GRUP AKTIF";
}

export function getEmptyTenantListMessage(filter: TenantListFilter): string {
  if (filter === "removed") {
    return "Belum ada grup yang dihapus.";
  }
  return "Belum ada grup aktif atau terdaftar.";
}

export function formatPendingGroups(groups: TenantGroup[]): string {
  const lines = [uiHeader("GRUP MENUNGGU PERSETUJUAN")];

  groups.forEach((group, index) => {
    lines.push(`${String(index + 1)}. *${formatNullableText(group.name)}*`);
    lines.push(`   ${uiField("Kode Grup", group.tenantCode)}`);
    lines.push(`   ${uiField("Status", "Menunggu")}`);
    if (index < groups.length - 1) lines.push("");
  });

  return lines.join("\n");
}

export function formatTenantList(groups: TenantGroup[], title: string): string {
  const cleanTitle = title.replace(/^\[/, "").replace(/\]$/, "").trim();
  const lines = [uiHeader(cleanTitle)];

  groups.forEach((group, index) => {
    lines.push(`${String(index + 1)}. *${formatNullableText(group.name)}*`);
    lines.push(`   ${uiField("Kode Grup", group.tenantCode)}`);
    lines.push(`   ${uiField("Status", group.status.toLowerCase())}`);
    lines.push(`   ${uiField("Pemilik", formatNullableText(group.ownerJid))}`);
    lines.push(`   ${uiField("Masa Aktif", formatDateId(group.expiresAt))}`);
    if (index < groups.length - 1) lines.push("");
  });

  return lines.join("\n");
}

export function formatActivatedTenant(tenantGroup: TenantGroup): string {
  return [
    uiHeader("GRUP BERHASIL DIAKTIFKAN"),
    uiBoldField("Grup", formatNullableText(tenantGroup.name)),
    uiBoldField("Kode Grup", tenantGroup.tenantCode),
    uiField("Pemilik Grup", formatNullableText(tenantGroup.ownerJid)),
    uiField("Masa Aktif", formatDateId(tenantGroup.expiresAt)),
  ].join("\n");
}

export function formatTenantInfo(tenantGroup: TenantGroup): string {
  return [
    uiHeader("INFO GRUP"),
    uiBoldField("Grup", formatNullableText(tenantGroup.name)),
    uiBoldField("Kode Grup", tenantGroup.tenantCode),
    uiField("Status", tenantGroup.status.toLowerCase()),
    uiField("Diblokir", tenantGroup.isBlocked ? "Ya" : "Tidak"),
    uiField("Pemilik Grup", formatNullableText(tenantGroup.ownerJid)),
    uiField("Masa Aktif", formatDateId(tenantGroup.expiresAt)),
  ].join("\n");
}
