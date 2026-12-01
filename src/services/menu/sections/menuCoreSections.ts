import type { TenantFeatureSetting } from "@prisma/client";
import type { MenuSection } from "../menu.types";

export class MenuCoreSections {

  protected buildAiSection(): MenuSection {
    return {
      title: "*── [ AI & CHAT ] ──*",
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
        ".roast [@user] (L)",
        ".puji [@user] (L)",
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
      title: "*── [ DOMPET & BANK ] ──*",
      items: [
        ".profile [@user]",
        ".temaprofil [beli|pakai]",
        ".dompet [@user]",
        ".ekonomigrup (Admin)",
        ".eventxp [durasi] (Admin)",
        ".poin",
        ".limit",
        ".xp",
        ".daily",
        ".weekly",
        ".monthly",
        ".levelup",
        ".atm <jumlah|all>",
        ".atmall",
        ".pull <jumlah|all>",
        ".pullall",
        ".transfer @user <jumlah>",
        ".tukar <jumlah poin>",
        ".buy <jumlah>",
        ".buyall",
        ".giftpoint @user <jumlah>",
        ".giftlimit @user <jumlah>",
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
      title: "*── [ RPG & CHAOS ] ──*",
      items: [
        ".mulung [Lv 1]",
        ".ojek [Lv 5]",
        ".kerja [Lv 10]",
        ".mancing [Lv 16]",
        ".berburu [Lv 22]",
        ".nambang [Lv 30]",
        ".korupsi",
        ".megakorupsi",
        ".pajak [@user]",
        ".bansos",
        ".maling @user",
        ".casino <jumlah|all>",
        ".duel @user <jumlah>",
        ".terimaduel",
        ".tolakduel",
        ".crypto market",
        ".cooldown",
      ],
    };
  }

  protected buildRpgInfiniteSection(featureSetting: TenantFeatureSetting | null): MenuSection | null {
    if (featureSetting && !featureSetting.gameEnabled) {
      return null;
    }

    return {
      title: "*── [ RPG INFINITE ] ──*",
      items: [
        ".inventory / .inv",
        ".kandang",
        ".petshop [beli <pet>]",
        ".telurpet <biasa|langka|mitos>",
        ".ekspedisipet [pet|klaim]",
        ".heal [jumlah]",
        ".adventure",
        ".nebang",
        ".berkebon",
        ".masak <resep>",
        ".makan <resep>",
        ".racik [resep]",
        ".pakai <item> [target]",
        ".shop <list|buy|sellall>",
        ".craft <alat|all>",
        ".upgrade <alat> [jml|max]",
        ".enchant [alat]",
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
        ".fighttitan",
        ".fightmonarch",
        ".fightoverlord",
        ".fightwarden",
        ".fightsovereign",
        ".berbisnis @user",
        ".dungeon [join|mulai]",
        ".serang @user",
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
      title: "*── [ BISNIS & KOLEKSI ] ──*",
      items: [
        ".misi / .quest",
        ".klaimmisi",
        ".achievement / .lencana",
        ".properti",
        ".beliproperti <kode> [qty]",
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
        ".trade @user <item> <qty>",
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
      title: "*── [ KARIR & PRESTIGE ] ──*",
      items: [
        ".karir",
        ".lamar <profesi>",
        ".shift",
        ".promosi",
        ".resign",
        ".startup",
        ".buatstartup <nama>",
        ".rekruit [jumlah]",
        ".upgradestartup",
        ".dividen",
        ".topstartup",
        ".pinjam <jumlah>",
        ".bayarutang [jml|all]",
        ".cekutang",
        ".asuransi",
        ".beliasuransi <paket|all>",
        ".bebaspenjara",
        ".bebasugd",
        ".prestige",
        ".rebirth",
        ".toprebirth",
        ".flex / .sultancard",
        ".networth / .cekaset",
      ],
    };
  }
}
