import { MenuGroupPages } from "./menuGroupPages";
import type { TenantFeatureSetting, TenantGroup } from "@prisma/client";
import type { MenuSection } from "../menu.types";
import { SUB_MENU_NAV_LINES } from "../menu.constants";

export class MenuCategories extends MenuGroupPages {

  protected buildGroupSubMenu(
    category: string,
    tenantGroup: TenantGroup | undefined,
    featureSetting: TenantFeatureSetting | null,
  ): string {
    const groupHeader = `Grup: ${this.formatGroupName(tenantGroup)}`;
    const footer = [
      ...SUB_MENU_NAV_LINES,
      "_Ketik .menu all untuk melihat seluruh daftar fitur._",
    ].join("\n");

    if (category === "ai") {
      return this.renderCategoryPage(
        "*── [ SUB-MENU: AI ] ──*",
        groupHeader,
        [this.buildAiSection()],
        footer,
      );
    }

    if (category === "rpg") {
      const sections: MenuSection[] = [];
      const rpg = this.buildRpgSection(featureSetting);
      const rpgInf = this.buildRpgInfiniteSection(featureSetting);
      const business = this.buildBusinessExpansionSection(featureSetting);
      const career = this.buildCareerEmpireSection(featureSetting);
      const arena = this.buildArenaGiveawaySection(featureSetting);
      const raidFarm = this.buildRaidFarmBuffBountySection(featureSetting);
      const politics = this.buildPoliticsClanAnalyticsSection(featureSetting);
      if (rpg) sections.push(rpg);
      if (rpgInf) sections.push(rpgInf);
      if (business) sections.push(business);
      if (career) sections.push(career);
      if (arena) sections.push(arena);
      if (raidFarm) sections.push(raidFarm);
      if (politics) sections.push(politics);
      sections.push(this.buildEconomySection());
      return this.renderCategoryPage("*── [ SUB-MENU: RPG ] ──*", groupHeader, sections, footer);
    }

    if (category === "bisnis" || category === "ekonomi" || category === "bank") {
      const sections: MenuSection[] = [this.buildEconomySection()];
      const business = this.buildBusinessExpansionSection(featureSetting);
      const career = this.buildCareerEmpireSection(featureSetting);
      const arena = this.buildArenaGiveawaySection(featureSetting);
      const raidFarm = this.buildRaidFarmBuffBountySection(featureSetting);
      const politics = this.buildPoliticsClanAnalyticsSection(featureSetting);
      if (business) sections.push(business);
      if (career) sections.push(career);
      if (arena) sections.push(arena);
      if (raidFarm) sections.push(raidFarm);
      if (politics) sections.push(politics);
      return this.renderCategoryPage("*── [ SUB-MENU: BISNIS ] ──*", groupHeader, sections, footer);
    }

    if (category === "anime" || category === "geek") {
      return this.renderCategoryPage(
        "*── [ SUB-MENU: ANIME ] ──*",
        groupHeader,
        [this.buildGeekNetworkSection(), this.buildAnimeRpSection()],
        footer,
      );
    }

    if (category === "game") {
      const sections: MenuSection[] = [];
      const gameSection = this.buildPureGameSection(featureSetting);
      const quickQuizSection = this.buildQuickQuizSection(featureSetting);
      if (gameSection) sections.push(gameSection);
      if (quickQuizSection) sections.push(quickQuizSection);
      return this.renderCategoryPage(
        "*── [ SUB-MENU: GAME ] ──*",
        groupHeader,
        sections.length > 0 ? sections : [{ title: "*── [ GAME NONAKTIF ] ──*", items: [] }],
        footer,
      );
    }

    if (category === "kasino") {
      const sections: MenuSection[] = [];
      const kasino = this.buildCasinoPackSection(featureSetting);
      const arena = this.buildArenaGiveawaySection(featureSetting);
      if (kasino) sections.push(kasino);
      if (arena) sections.push(arena);
      return this.renderCategoryPage(
        "*── [ SUB-MENU: KASINO ] ──*",
        groupHeader,
        sections.length > 0 ? sections : [{ title: "*── [ GAME NONAKTIF ] ──*", items: [] }],
        footer,
      );
    }

    if (category === "sosial") {
      const sections: MenuSection[] = [this.buildSocialDramaSection(), this.buildAnimeRpSection()];
      const politics = this.buildPoliticsClanAnalyticsSection(featureSetting);
      if (politics) sections.push(politics);
      return this.renderCategoryPage(
        "*── [ SUB-MENU: SOSIAL ] ──*",
        groupHeader,
        sections,
        footer,
      );
    }

    if (category === "fun") {
      return this.renderCategoryPage(
        "*── [ SUB-MENU: FUN ] ──*",
        groupHeader,
        [this.buildFunSection(), this.buildLocalFunBankSection()],
        footer,
      );
    }

    if (category === "media") {
      return this.renderCategoryPage(
        "*── [ SUB-MENU: MEDIA ] ──*",
        groupHeader,
        [
          this.buildMediaCreativeSection(),
          this.buildPhotoMemeSection(),
          this.buildAudioToolsSection(),
          this.buildDownloaderSection(),
        ],
        footer,
      );
    }

    if (category === "util" || category === "tools" || category === "alat") {
      const sections: MenuSection[] = [
        this.buildDailyUtilitySection(),
        this.buildPublicInfoSection(),
        this.buildInteractiveToolsSection(),
      ];
      const utility = this.buildUtilitySection(featureSetting);
      if (utility) sections.push(utility);
      return this.renderCategoryPage("*── [ SUB-MENU: UTIL ] ──*", groupHeader, sections, footer);
    }

    if (category === "islami") {
      return this.renderCategoryPage(
        "*── [ SUB-MENU: ISLAMI ] ──*",
        groupHeader,
        [this.buildIslamiSection()],
        footer,
      );
    }

    if (category === "info") {
      return this.renderCategoryPage(
        "*── [ SUB-MENU: INFO ] ──*",
        groupHeader,
        [
          this.buildPublicInfoSection(),
          this.buildDailyUtilitySection(),
          this.buildGeekNetworkSection(),
        ],
        footer,
      );
    }

    const sections: MenuSection[] = [this.buildInteractiveToolsSection()];
    const utility = this.buildUtilitySection(featureSetting);
    if (utility) sections.push(utility);
    return this.renderCategoryPage("*── [ SUB-MENU: GRUP ] ──*", groupHeader, sections, footer);
  }
}
