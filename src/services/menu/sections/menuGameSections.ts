import { MenuCoreSections } from "./menuCoreSections";
import type { TenantFeatureSetting } from "@prisma/client";
import type { MenuSection } from "../menu.types";

export class MenuGameSections extends MenuCoreSections {

  protected buildArenaGiveawaySection(
    featureSetting: TenantFeatureSetting | null,
  ): MenuSection | null {
    if (featureSetting && !featureSetting.gameEnabled) {
      return null;
    }

    return {
      title: "*── [ ARENA & HADIAH ] ──*",
      items: [
        ".danakaget <uang> <kuota>",
        ".ambilkaget",
        ".poinkaget <poin> <kuota>",
        ".ambilpoin",
        ".traktir <uang>",
        ".lotere",
        ".belitiket <00-99>",
        ".undilotere",
        ".jackpot",
        ".balapkuda <1-5> <uang>",
        ".balapsiput <1-5> <uang>",
        ".aduayam [sisi] <uang>",
        ".tebakwarna <warna> <uang>",
        ".duelpoin @user <poin>",
        ".terimaduelpoin",
        ".tolakduelpoin",
        ".sabungpet @user <uang>",
        ".tokopoin",
        ".belikotak <tier> [qty]",
        ".sedekah <uang>",
      ],
    };
  }

  protected buildRaidFarmBuffBountySection(
    featureSetting: TenantFeatureSetting | null,
  ): MenuSection | null {
    if (featureSetting && !featureSetting.gameEnabled) {
      return null;
    }

    return {
      title: "*── [ RAID & LADANG ] ──*",
      items: [
        ".worldboss",
        ".serangboss",
        ".statusboss",
        ".topdamage [all|riwayat]",
        ".skill",
        ".upskill <stat> [jml]",
        ".resetskill",
        ".ladang",
        ".tanam <bibit> [jml]",
        ".siram",
        ".panenladang",
        ".pasarharga",
        ".jualsemua",
        ".blackmarket",
        ".belibuff <item|all> [jml]",
        ".buffaktif",
        ".gunakan <item|all> [jml|all]",
        ".bounty @user <uang>",
        ".listbounty",
        ".burubounty @user",
      ],
    };
  }

  protected buildPoliticsClanAnalyticsSection(
    featureSetting: TenantFeatureSetting | null,
  ): MenuSection | null {
    if (featureSetting && !featureSetting.gameEnabled) {
      return null;
    }

    return {
      title: "*── [ POLITIK & STATS ] ──*",
      items: [
        ".pemilu [lantik]",
        ".daftarcalon [slogan]",
        ".coblos <@calon|no>",
        ".presiden",
        ".bagianggaran [uang]",
        ".danarakyat [uang]",
        ".flashevent / .cuacagrup [picu]",
        ".kudeta",
        ".gengupgrade",
        ".gengbuff",
        ".gengwar <nama>",
        ".bandingkan @user",
        ".targetrank",
        ".riwayat [jumlah]",
        ".statistik [@user]",
        ".halloffame",
      ],
    };
  }

  protected buildPureGameSection(featureSetting: TenantFeatureSetting | null): MenuSection | null {
    if (featureSetting && !featureSetting.gameEnabled) {
      return null;
    }

    return {
      title: "*── [ GAME & KUIS ] ──*",
      items: [
        ".kuis",
        ".family100",
        ".mtk",
        ".tebakkata",
        ".tebakemoji",
        ".tebakangka",
        ".katla",
        ".caklontong",
        ".bom",
        ".slot [taruhan|allin]",
        ".tictactoe @user",
        ".werewolf / .ww",
        ".undercover / .uc",
        ".sambungkata",
        ".war [buat|join|mulai]",
        ".attack @user",
        ".clue",
        ".nyerah",
      ],
    };
  }

  protected buildQuickQuizSection(featureSetting: TenantFeatureSetting | null): MenuSection | null {
    if (featureSetting && !featureSetting.gameEnabled) {
      return null;
    }

    return {
      title: "*── [ TEBAK CEPAT ] ──*",
      items: [
        ".susunkata",
        ".tebakbendera",
        ".siapakahaku",
        ".tebakkalimat",
        ".tebaklirik",
        ".tekateki",
        ".asahotak",
        ".tebakkimia",
        ".tebakibukota",
        ".tebakprovinsi",
        ".tebaklagu",
        ".benarsalah",
      ],
    };
  }

  protected buildCasinoPackSection(featureSetting: TenantFeatureSetting | null): MenuSection | null {
    if (featureSetting && !featureSetting.gameEnabled) {
      return null;
    }

    return {
      title: "*── [ KASINO & KARTU ] ──*",
      items: [
        ".blackjack / .bj <uang>",
        ".hilow <uang>",
        ".suit <pilih|@user> [uang]",
        ".dadu [uang|all]",
        ".koin <gambar|angka> <uang>",
        ".roulette <pilihan> <uang>",
        ".tebakdadu <1-6> <uang>",
        ".russian",
        ".spin / .wheel",
      ],
    };
  }
}
