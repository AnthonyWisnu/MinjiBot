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
        ".danakaget <uang> <kuota> [Lv 15 | 24j]",
        ".ambilkaget [Lv 15 | 24j]",
        ".poinkaget <poin> <kuota> [Lv 15 | 24j]",
        ".ambilpoin [Lv 15 | 24j]",
        ".traktir <uang> [Lv 15 | 24j]",
        ".lotere [Lv 15 | 24j]",
        ".belitiket <00-99> [Lv 15 | 24j]",
        ".undilotere",
        ".jackpot",
        ".balapkuda <1-5> <uang>",
        ".balapsiput <1-5> <uang>",
        ".aduayam [sisi] <uang>",
        ".tebakwarna <warna> <uang>",
        ".duelpoin @user <poin> [Lv 15 | 24j]",
        ".terimaduelpoin",
        ".tolakduelpoin",
        ".sabungpet @user <uang> [Lv 15 | 24j]",
        ".tokopoin",
        ".belikotak <tier> [qty]",
        ".sedekah <uang> [Lv 15 | 24j]",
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
        ".serangboss [Maks 10/hari]",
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
        ".bounty @user <uang> [Lv 15 | 24j]",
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
        ".daftarcalon [slogan] [Lv 15]",
        ".coblos <@calon|no>",
        ".presiden",
        ".bagianggaran [uang]",
        ".danarakyat [uang]",
        ".flashevent / .cuacagrup [picu] (Owner)",
        ".kudeta [Lv 30]",
        ".gengupgrade",
        ".gengbuff",
        ".gengwar <nama> [2+ Member Lv 15]",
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
        ".werewolf / .ww [Usia 24j]",
        ".undercover / .uc [Usia 24j]",
        ".sambungkata",
        ".war [buat|join|mulai] [Lv 15 | 24j]",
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
        ".suit <pilih|@user> [uang] [PvP: Lv 15]",
        ".dadu [uang|all]",
        ".koin <gambar|angka> <uang>",
        ".roulette <pilihan> <uang>",
        ".tebakdadu <1-6> <uang>",
        ".russian",
        ".spin / .wheel [Lv 5]",
      ],
    };
  }
}
