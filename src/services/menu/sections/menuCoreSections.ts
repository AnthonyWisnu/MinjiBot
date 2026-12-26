import type { TenantFeatureSetting } from "@prisma/client";
import type { MenuSection } from "../menu.types";

export class MenuCoreSections {

  protected buildAiSection(): MenuSection {
    return {
      title: "*[ AI & CHAT ]*",
      items: [
        ".ai <tanya/foto> (L)",
        ".tanya <tanya/foto> (L)",
        ".gpt <tanya/foto> (L)",
        ".minji <tanya/foto> (L)",
        ".simi <obrolan> (L)",
        ".ringkas [10-40] (L)",
        ".tanyachat <tanya> (L)",
        ".ocr / .baca (L)",
        ".jelaskanfoto (L)",
        ".roast [@anggota] (L)",
        ".puji [@anggota] (L)",
        ".pantunai <topik> (L)",
        ".cerpen <tema> (L)",
        ".curhat <cerita> (L)",
        ".debat <topik> (L)",
        ".koding <soal> (L)",
        ".perbaiki <teks> (L)",
        ".summarize <teks> (L)",
        ".ide <topik> (L)",
      ],
    };
  }

  protected buildEconomySection(): MenuSection {
    return {
      title: "*[ DOMPET & BANK ]*",
      items: [
        ".profile [@anggota]",
        ".temaprofil [beli|pakai]",
        ".dompet [@anggota]",
        ".ekonomigrup (Admin)",
        ".eventxp [durasi] (Pemilik Bot)",
        ".poin",
        ".limit",
        ".xp",
        ".daily",
        ".weekly [Usia 7h]",
        ".monthly [Usia 14h]",
        ".levelup",
        ".atm <jumlah|all>",
        ".atmall",
        ".pull <jumlah|all>",
        ".pullall",
        ".transfer @anggota <jumlah> [Lv 15 | 24j]",
        ".tukar <jumlah poin>",
        ".belilimit <jumlah>",
        ".buyall",
        ".giftpoint @anggota <jumlah> [Lv 15 | 24j]",
        ".giftlimit @anggota <jumlah> [Lv 15 | 24j]",
        ".topnetworth / .top networth",
        ".toprich",
        ".leaderboard",
        ".toprank",
        ".toppoint",
        ".toplevel",
        ".topstreak",
        ".topmenang",
        ".topdermawan",
        ".stats",
        ".topaktif",
        ".season",
        ".topglobal [kategori]",
        ".seasonhistory [angka]",
        ".deletemydata",
      ],
    };
  }

  protected buildRpgSection(featureSetting: TenantFeatureSetting | null): MenuSection | null {
    if (featureSetting && !featureSetting.gameEnabled) {
      return null;
    }

    return {
      title: "*[ RPG & CHAOS ]*",
      items: [
        ".mulung [Lv 1]",
        ".ojek [Lv 5]",
        ".kerja [Lv 10]",
        ".mancing [Lv 16]",
        ".berburu [Lv 22]",
        ".nambang [Lv 30]",
        ".korupsi [Lv 25]",
        ".megakorupsi [Lv 75]",
        ".pajak [@anggota]",
        ".bansos",
        ".maling @anggota",
        ".casino <jumlah|all>",
        ".duel @anggota <jumlah> [Lv 15 | 24j]",
        ".terimaduel",
        ".tolakduel",
        ".crypto <market|buy|sell|portofolio>",
        ".cooldown",
      ],
    };
  }

  protected buildRpgInfiniteSection(featureSetting: TenantFeatureSetting | null): MenuSection | null {
    if (featureSetting && !featureSetting.gameEnabled) {
      return null;
    }

    return {
      title: "*[ RPG INFINITE ]*",
      items: [
        ".inventory / .inv",
        ".kandang",
        ".petshop [beli <pet>]",
        ".telurpet <biasa|langka|mitos> [Lv 1/12/40]",
        ".ekspedisipet [pet|klaim]",
        ".heal [jumlah]",
        ".adventure [Lv 10]",
        ".nebang",
        ".berkebon",
        ".masak <resep>",
        ".makan <resep>",
        ".racik [resep]",
        ".pakai <item> [target]",
        ".shop <list|buy|sellall>",
        ".craft <alat|all>",
        ".upgrade <alat> [jml|max]",
        ".enchant [alat] [Gear Lv 20+]",
        ".repair <alat|all>",
        ".open <crate>",
        ".feed <pet> [qty|all]",
        ".ramuan <pet> [qty|all]",
        ".pilihpet <nama>",
        ".evolusi [pet]",
        ".fight [nama]",
        ".fightkucing",
        ".fightkyubi",
        ".fightcentaur",
        ".fightgriffin",
        ".fightnaga",
        ".fightphonix",
        ".fighttitan [Gear Lv 15+]",
        ".fightmonarch [Gear Lv 22+]",
        ".fightoverlord [Gear Lv 27+]",
        ".fightwarden [Lv 120 | Gear 40 | 3 Pet 40]",
        ".fightsovereign [Lv 160 | Gear 45 | 3 Pet 40 | Divine]",
        ".berbisnis @anggota [Lv 15 | 24j]",
        ".dungeon [join|mulai] [Co-op]",
        ".serang @anggota [Target >= 500rb]",
      ],
    };
  }

  protected buildBusinessExpansionSection(
    featureSetting: TenantFeatureSetting | null,
  ): MenuSection | null {
    if (featureSetting && !featureSetting.gameEnabled) {
      return null;
    }

    return {
      title: "*[ BISNIS & KOLEKSI ]*",
      items: [
        ".misi / .quest",
        ".klaimmisi",
        ".achievement / .lencana",
        ".properti [Lv 1-230]",
        ".beliproperti <kode> [qty] [Lv 1-230]",
        ".jualproperti <kode> [qty]",
        ".panen / .collect",
        ".gaji",
        ".deposito [jumlah|info]",
        ".cairdeposito",
        ".saham",
        ".belisaham <kode> <lot>",
        ".jualsaham <kode> <lot|all>",
        ".dividensaham",
        ".portofolio",
        ".hargakripto [coin]",
        ".gachakartu [1-10] / .pullcard",
        ".koleksi",
        ".trade @anggota <item> <qty> [Lv 15 | 24j]",
        ".buatkode <kode> <lim> <rp>",
        ".redeem <kode>",
        ".listkode",
      ],
    };
  }

  protected buildCareerEmpireSection(
    featureSetting: TenantFeatureSetting | null,
  ): MenuSection | null {
    if (featureSetting && !featureSetting.gameEnabled) {
      return null;
    }

    return {
      title: "*[ KARIR & PRESTIGE ]*",
      items: [
        ".karir [Lv 1-200]",
        ".lamar <profesi> [Lv 1-200]",
        ".shift",
        ".promosi",
        ".resign",
        ".startup [Lv 30]",
        ".buatstartup <nama> [Lv 30]",
        ".rekruit [jumlah] [Lv 30]",
        ".upgradestartup [Lv 30]",
        ".dividen [Lv 30]",
        ".topstartup",
        ".pinjam <jumlah> [Lv 15 | 24j]",
        ".bayarutang [jml|all]",
        ".cekutang",
        ".asuransi",
        ".beliasuransi <paket|all>",
        ".bebaspenjara",
        ".bebasugd",
        ".prestige [Lv 100]",
        ".rebirth [Lv 100]",
        ".toprebirth",
        ".flex / .sultancard",
        ".networth / .cekaset",
      ],
    };
  }
}
