import { MenuCategories } from "./sections/menuCategories";
import type { MenuSection, SearchableMenuEntry } from "./menu.types";
import type { CommandContext } from "../../types/command";
import os from "node:os";
import { TenantFeatureRepository } from "../../repositories/tenantFeature.repository";

export class MenuService extends MenuCategories {
  constructor(private readonly tenantFeatureRepository = new TenantFeatureRepository()) { super(); }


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

    const cpus = os.cpus();
    const cpuCores = cpus.length;
    const totalMemGb = (os.totalmem() / (1024 * 1024 * 1024)).toFixed(1);
    const freeMemGb = (os.freemem() / (1024 * 1024 * 1024)).toFixed(1);

    return [
      `Halo @~${rawNumber}`,
      `*── [ MINJIBOT V3 ] ──*`,
      `• Hari: ${dayName}, ${dateFormatted}`,
      `• Waktu: ${timeFormatted} WIB`,
      `• Server: ${String(cpuCores)} Core · RAM ${freeMemGb}/${totalMemGb} GB`,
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

    return `${header}\n\n${this.buildCompactOverview(context)}`;
  }

  private buildCompactOverview(context: CommandContext): string {
    const groupName = this.formatGroupName(context.tenantGroup);
    const roleTag = context.role.replace("_", " ");
    const adminHint =
      context.role === "SUPER_OWNER"
        ? "\n┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄\n• Kontrol Owner: .panel · .setglobalgroup <on|off> · .season reset · .ownermenu"
        : context.role === "TENANT_OWNER" || context.role === "TENANT_ADMIN"
          ? "\n┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄\n• Kontrol Admin: .panel · .welcome · .antilink · .antispam · .warn"
          : "";

    return [
      `• Grup: ${groupName} · Role: ${roleTag}`,
      "┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄",
      "*Mulai Cepat V3:*",
      "1. .season (cek periode Season 30 hari)",
      "2. .topglobal (klasemen Sultan/Level/XP/Geng)",
      "3. .profile (kartu profil visual & Net Worth)",
      "4. .daily (klaim modal harian)",
      "5. .carifitur <kata> (cari ratusan fitur)",
      "┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄",
      "*Sub-Menu Kategori:*",
      "• .menu ai · .menu rpg · .menu bisnis",
      "• .menu game · .menu kasino · .menu sosial",
      "• .menu fun · .menu anime · .menu media",
      "• .menu util · .menu islami · .menu info · .menu grup",
      adminHint,
      "┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄",
      "Ketik *.menu all* untuk melihat seluruh daftar command lengkap.",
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
        title: "*── [ BANTUAN ] ──*",
        items: [".carifitur <kata>", ".panel / .tenantstatus", ".status", ".menu"],
      },
    ];

    const entries: SearchableMenuEntry[] = [];
    const seenUsage = new Set<string>();

    for (const section of sections) {
      const category = section.title
        .replace(/^\*──\s*\[\s*/, "")
        .replace(/\s*\]\s*──\*$/, "")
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
export const menuService = new MenuService();
