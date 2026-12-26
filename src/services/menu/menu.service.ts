import type { GlobalRedeemCode } from "@prisma/client";
import { MenuCategories } from "./sections/menuCategories";
import type { MenuSection, SearchableMenuEntry } from "./menu.types";
import type { CommandContext } from "../../types/command";
import { parseClaimedJids } from "../../repositories/globalRedeemCode.repository";
import { TenantFeatureRepository } from "../../repositories/tenantFeature.repository";
import { getIdentityCandidateJids, normalizeUserJid } from "../../utils/jid";
import { uiHeader } from "../../utils/mobileUi";
import { globalRedeemService } from "../redeem/globalRedeem.service";

export interface ActiveRedeemMenuLookup {
  listCachedActiveCodesForGroup(groupJid: string, now?: Date): Promise<GlobalRedeemCode[]>;
}

export class MenuService extends MenuCategories {
  constructor(
    private readonly tenantFeatureRepository = new TenantFeatureRepository(),
    private readonly activeRedeemLookup: ActiveRedeemMenuLookup | null = null,
  ) { super(); }


  buildHeader(context: CommandContext): string {
    const rawNumber = context.senderUserJid.split("@")[0] ?? context.senderUserJid;
    const now = new Date();

    const dayName = new Intl.DateTimeFormat("id-ID", {
      weekday: "long",
      timeZone: "Asia/Jakarta",
    }).format(now);

    const dateFormatted = new Intl.DateTimeFormat("id-ID", {
      day: "2-digit",
      month: "long",
      year: "numeric",
      timeZone: "Asia/Jakarta",
    }).format(now);

    const timeFormatted = new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
      timeZone: "Asia/Jakarta",
    }).format(now);

    return [
      `Halo @${rawNumber}`,
      uiHeader("MINJIBOT"),
      `• Hari: ${dayName}, ${dateFormatted}`,
      `• Waktu: ${timeFormatted} WIB`,
    ].join("\n");
  }

  async buildMenu(context: CommandContext): Promise<string> {
    const header = this.buildHeader(context);
    if (!context.isGroup) {
      return `${header}\n\n${this.buildPrivateMenu(context)}`;
    }

    const sub = (context.args[0] ?? "").trim().toLowerCase();
    if (sub === "all" || sub === "semua") {
      const body = await this.buildGroupMenu(context);
      return `${header}\n\n${body}`;
    }

    if (
      sub &&
      [
        "ai",
        "rpg",
        "bisnis",
        "ekonomi",
        "bank",
        "game",
        "kasino",
        "sosial",
        "fun",
        "anime",
        "geek",
        "media",
        "util",
        "tools",
        "alat",
        "grup",
        "group",
        "islami",
        "info",
      ].includes(sub)
    ) {
      const tenantGroup = context.tenantGroup;
      const featureSetting = tenantGroup
        ? await this.tenantFeatureRepository.findByGroupJid(tenantGroup.groupJid)
        : null;
      return `${header}\n\n${this.buildGroupSubMenu(sub, tenantGroup, featureSetting)}`;
    }

    return `${header}\n\n${await this.buildCompactOverview(context)}`;
  }

  private async resolveActiveEventHint(context: CommandContext): Promise<string> {
    if (!this.activeRedeemLookup || !context.isGroup || !context.tenantGroup) return "";
    try {
      const active = await this.activeRedeemLookup.listCachedActiveCodesForGroup(context.chatJid);
      if (active.length === 0) return "";
      const viewerSet = new Set(
        getIdentityCandidateJids(context.senderUserJid, context.senderAltJids)
          .map(normalizeUserJid)
          .filter(Boolean),
      );
      const claimable = active.filter((rec) => {
        const claimed = new Set(parseClaimedJids(rec.claimedByJids).map(normalizeUserJid).filter(Boolean));
        return !Array.from(viewerSet).some((jid) => claimed.has(jid));
      });
      if (claimable.length === 0) {
        return `\n• Kode Event Aktif: ${String(active.length)} kode (.listkode)`;
      }
      const first = claimable[0];
      if (!first) return "";
      const rem = Math.max(0, first.maxClaims - first.claimedCount);
      const extra = claimable.length > 1 ? ` (+${String(claimable.length - 1)} lainnya)` : "";
      return `\n• Event Aktif: *.redeem ${first.code}* (Sisa ${String(rem)}/${String(first.maxClaims)})${extra} · .listkode`;
    } catch {
      return "";
    }
  }

  private formatRoleLabel(role: CommandContext["role"]): string {
    switch (role) {
      case "SUPER_OWNER":
        return "Pemilik Bot";
      case "TENANT_OWNER":
        return "Pemilik Grup";
      case "TENANT_ADMIN":
        return "Admin Grup";
      default:
        return "Anggota";
    }
  }

  private async buildCompactOverview(context: CommandContext): Promise<string> {
    const groupName = this.formatGroupName(context.tenantGroup);
    const roleTag = this.formatRoleLabel(context.role);
    const eventHint = await this.resolveActiveEventHint(context);
    const adminHint =
      context.role === "SUPER_OWNER"
        ? "\n┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄\n*Kontrol Pemilik Bot:*\n• .panel · .setglobalgroup · .season reset · .ownermenu"
        : context.role === "TENANT_OWNER" || context.role === "TENANT_ADMIN"
          ? "\n┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄\n*Kontrol Admin:*\n• .panel · .welcome · .antilink · .antispam · .warn"
          : "";

    return [
      `• Grup: *${groupName}*`,
      `• Status: *${roleTag}*${eventHint}`,
      "┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄",
      "*Mulai Cepat:*",
      "1. *.season* (cek periode Season 30 hari)",
      "2. *.topglobal* (klasemen lintas grup)",
      "3. *.profile* (kartu profil & kekayaan)",
      "4. *.daily* (klaim modal harian)",
      "5. *.carifitur <kata>* (cari ratusan fitur)",
      "┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄",
      "*Sub-Menu Kategori:*",
      "• .menu ai · .menu rpg · .menu bisnis",
      "• .menu game · .menu kasino · .menu sosial",
      "• .menu fun · .menu anime · .menu media",
      "• .menu util · .menu islami · .menu info",
      "• .menu grup",
      adminHint,
      "┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄",
      "Ketik *.menu all* untuk melihat seluruh daftar fitur lengkap.",
    ]
      .filter((line, idx, arr) => !(line === "" && arr[idx - 1] === ""))
      .join("\n");
  }

  protected async buildGroupMenu(context: CommandContext): Promise<string> {
    const tenantGroup = context.tenantGroup;
    const featureSetting = tenantGroup
      ? await this.tenantFeatureRepository.findByGroupJid(tenantGroup.groupJid)
      : null;

    if (context.role === "SUPER_OWNER") {
      return this.buildSuperOwnerGroupMenu(tenantGroup, featureSetting);
    }

    if (context.role === "TENANT_OWNER") {
      return this.buildTenantOwnerGroupMenu(tenantGroup, featureSetting);
    }

    if (context.role === "TENANT_ADMIN") {
      return this.buildTenantAdminGroupMenu(tenantGroup, featureSetting);
    }

    return this.buildPublicGroupMenu(tenantGroup, featureSetting);
  }

  getSearchableCatalog(): SearchableMenuEntry[] {
    const sections: MenuSection[] = [
      ...this.buildCommonGroupSections(null),
      this.buildModerationSection(true),
      {
        title: "*[ BANTUAN ]*",
        items: [".carifitur <kata>", ".panel / .tenantstatus", ".status", ".menu"],
      },
    ];

    const entries: SearchableMenuEntry[] = [];
    const seenUsage = new Set<string>();

    for (const section of sections) {
      const category = section.title
        .replace(/^\*(?:──\s*)?\[\s*/, "")
        .replace(/\s*\](?:\s*──)?\*$/, "")
        .trim();

      for (const usage of section.items) {
        if (seenUsage.has(usage)) continue;
        seenUsage.add(usage);

        const mentioned: string[] = [];
        for (const match of usage.matchAll(/(?:^|[\s/])\.([a-z0-9-]+)/gi)) {
          const token = match[1]?.toLowerCase();
          if (token && !mentioned.includes(token)) {
            mentioned.push(token);
          }
        }
        const primaryCommand = mentioned[0] ?? "";
        if (!primaryCommand) continue;

        entries.push({
          usage,
          primaryCommand,
          mentionedCommands: mentioned,
          category,
        });
      }
    }

    return entries;
  }
}

export type { MenuSection, SearchableMenuEntry } from "./menu.types";
export const menuService = new MenuService(new TenantFeatureRepository(), globalRedeemService);
