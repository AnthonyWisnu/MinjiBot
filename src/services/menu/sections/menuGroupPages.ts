import { MenuPrivatePages } from "./menuPrivatePages";
import type { TenantFeatureSetting, TenantGroup } from "@prisma/client";
import type { MenuSection } from "../menu.types";
import { formatDateId } from "../../../utils/format";
import { SUB_MENU_NAV_LINES, MENU_LEGEND } from "../menu.constants";
import { countSectionItems } from "./menuLayout";

export class MenuGroupPages extends MenuPrivatePages {
  protected buildCommonGroupSections(featureSetting: TenantFeatureSetting | null): MenuSection[] {
    const sections: MenuSection[] = [this.buildAiSection(), this.buildEconomySection()];

    const rpg = this.buildRpgSection(featureSetting);
    if (rpg) sections.push(rpg);

    const rpgInf = this.buildRpgInfiniteSection(featureSetting);
    if (rpgInf) sections.push(rpgInf);

    const business = this.buildBusinessExpansionSection(featureSetting);
    if (business) sections.push(business);

    const career = this.buildCareerEmpireSection(featureSetting);
    if (career) sections.push(career);

    const arena = this.buildArenaGiveawaySection(featureSetting);
    if (arena) sections.push(arena);

    const raidFarm = this.buildRaidFarmBuffBountySection(featureSetting);
    if (raidFarm) sections.push(raidFarm);

    const politics = this.buildPoliticsClanAnalyticsSection(featureSetting);
    if (politics) sections.push(politics);

    const games = this.buildPureGameSection(featureSetting);
    if (games) sections.push(games);

    const quickQuizzes = this.buildQuickQuizSection(featureSetting);
    if (quickQuizzes) sections.push(quickQuizzes);

    const casinoPack = this.buildCasinoPackSection(featureSetting);
    if (casinoPack) sections.push(casinoPack);

    sections.push(
      this.buildSocialDramaSection(),
      this.buildFunSection(),
      this.buildLocalFunBankSection(),
      this.buildAnimeRpSection(),
      this.buildMediaCreativeSection(),
      this.buildPhotoMemeSection(),
      this.buildAudioToolsSection(),
      this.buildDownloaderSection(),
      this.buildIslamiSection(),
      this.buildPublicInfoSection(),
      this.buildDailyUtilitySection(),
      this.buildGeekNetworkSection(),
      this.buildInteractiveToolsSection(),
    );

    const utility = this.buildUtilitySection(featureSetting);
    if (utility) sections.push(utility);

    return sections;
  }

  protected buildSuperOwnerGroupMenu(
    tenantGroup: TenantGroup | undefined,
    featureSetting: TenantFeatureSetting | null,
  ): string {
    const sections: MenuSection[] = [
      {
        title: "*── [ MANAJEMEN SEWA ] ──*",
        items: [
          ".activatetenant <kode> <owner>",
          ".listtenant",
          ".tenantinfo <kode>",
          ".extendtenant <kode> <durasi>",
          ".settenantexpire <kode> <tgl>",
          ".blocktenant <kode>",
          ".unblocktenant <kode>",
          ".removetenant <kode>",
          ".purgetenant <kode>",
          ".addlimitall <kode> <jumlah>",
          ".addmoney @user <jumlah>",
          ".setmoney @user <jumlah>",
          ".maxakun [@user]",
          ".setglobalgroup <on|off>",
          ".season reset",
          ".pajaktop <persen>",
          ".transferowner @user",
          ".addtenantadmin <nomor>",
          ".removetenantadmin <nomor>",
          ".listtenantadmin",
          ".bc [-raw] [-tag] [kode] <pesan>",
        ],
      },
      this.buildModerationSection(true),
      ...this.buildCommonGroupSections(featureSetting),
      {
        title: "*── [ PENGATURAN ] ──*",
        items: [
          ".feature <fitur> <on/off>",
          ".carifitur <kata>",
          ".status",
          ".panel / .tenantstatus",
          ".ownermenu",
          ".tenantmenu",
          ".featuremenu",
          ".menu",
        ],
      },
    ];

    const total = countSectionItems(sections);
    return this.renderNumberedSections(
      [
        "*── [ DASHBOARD OWNER ] ──*",
        `Grup: ${this.formatGroupName(tenantGroup)}`,
        `Kode: ${tenantGroup ? tenantGroup.tenantCode : "-"}`,
        `Status: ${tenantGroup ? tenantGroup.status.toLowerCase() : "belum terdaftar"}`,
        `Exp: ${tenantGroup ? formatDateId(tenantGroup.expiresAt) : "-"}`,
        `Total: ${String(total)} Fitur Tersedia`,
        MENU_LEGEND,
        "",
        ...SUB_MENU_NAV_LINES,
      ],
      sections,
      SUB_MENU_NAV_LINES,
    );
  }

  protected buildTenantOwnerGroupMenu(
    tenantGroup: TenantGroup | undefined,
    featureSetting: TenantFeatureSetting | null,
  ): string {
    const sections: MenuSection[] = [
      {
        title: "*── [ PENGATURAN SEWA ] ──*",
        items: [
          ".feature <fitur> <on/off>",
          ".welcome [on|off]",
          ".setwelcome <pesan>",
          ".goodbye [on|off]",
          ".setgoodbye <pesan>",
          ".transferowner @user",
          ".addtenantadmin <nomor>",
          ".removetenantadmin <nomor>",
          ".listtenantadmin",
          ".pajaktop <persen>",
        ],
      },
      this.buildModerationSection(true),
      ...this.buildCommonGroupSections(featureSetting),
      {
        title: "*── [ INFORMASI ] ──*",
        items: [".panel / .tenantstatus", ".carifitur <kata>", ".status", ".menu"],
      },
    ];

    const total = countSectionItems(sections);
    return this.renderNumberedSections(
      [
        "*── [ DASHBOARD SEWA ] ──*",
        `Grup: ${this.formatGroupName(tenantGroup)}`,
        `Kode: ${tenantGroup ? tenantGroup.tenantCode : "-"}`,
        `Status: ${tenantGroup ? tenantGroup.status.toLowerCase() : "belum terdaftar"}`,
        `Exp: ${tenantGroup ? formatDateId(tenantGroup.expiresAt) : "-"}`,
        `Total: ${String(total)} Fitur Tersedia`,
        MENU_LEGEND,
        "",
        ...SUB_MENU_NAV_LINES,
      ],
      sections,
      SUB_MENU_NAV_LINES,
    );
  }

  protected buildTenantAdminGroupMenu(
    tenantGroup: TenantGroup | undefined,
    featureSetting: TenantFeatureSetting | null,
  ): string {
    const sections: MenuSection[] = [
      {
        title: "*── [ ATUR GRUP ] ──*",
        items: [
          ".welcome [on|off] (Admin)",
          ".setwelcome <pesan> (Admin)",
          ".goodbye [on|off] (Admin)",
          ".setgoodbye <pesan> (Admin)",
          ".listtenantadmin (Admin)",
        ],
      },
      this.buildModerationSection(false),
      ...this.buildCommonGroupSections(featureSetting),
      {
        title: "*── [ INFORMASI ] ──*",
        items: [".panel / .tenantstatus", ".carifitur <kata>", ".status", ".menu"],
      },
    ];

    const total = countSectionItems(sections);
    return this.renderNumberedSections(
      [
        "*── [ DASHBOARD ADMIN ] ──*",
        `Grup: ${this.formatGroupName(tenantGroup)}`,
        `Total: ${String(total)} Fitur Tersedia`,
        MENU_LEGEND,
        "",
        ...SUB_MENU_NAV_LINES,
      ],
      sections,
      SUB_MENU_NAV_LINES,
    );
  }

  protected buildPublicGroupMenu(
    tenantGroup: TenantGroup | undefined,
    featureSetting: TenantFeatureSetting | null,
  ): string {
    const sections: MenuSection[] = [
      ...this.buildCommonGroupSections(featureSetting),
      {
        title: "*── [ BANTUAN ] ──*",
        items: [".carifitur <kata>", ".kontakowner / .owner", ".menu"],
      },
    ];

    const total = countSectionItems(sections);
    return this.renderNumberedSections(
      [
        "*── [ MINJIBOT MENU ] ──*",
        `Grup: ${this.formatGroupName(tenantGroup)}`,
        `Total: ${String(total)} Fitur Aktif`,
        MENU_LEGEND,
        "",
        ...SUB_MENU_NAV_LINES,
      ],
      sections,
      SUB_MENU_NAV_LINES,
    );
  }
}
