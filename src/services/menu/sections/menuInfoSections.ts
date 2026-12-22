import { MenuFunSections } from "./menuFunSections";
import type { MenuSection } from "../menu.types";

export class MenuInfoSections extends MenuFunSections {
  protected buildMediaCreativeSection(): MenuSection {
    return {
      title: "*── [ MEDIA & STIKER ] ──*",
      items: [
        ".s / .sticker",
        ".sa (stiker suara)",
        ".smeme <atas|bawah>",
        ".brat <teks>",
        ".ttp <teks>",
        ".emojimix <e1>+<e2>",
        ".tahta <teks>",
        ".carbon <kode>",
        ".wm <pack>|<author>",
        ".style <teks>",
        ".cekreso",
        ".resize <w> <h>",
        ".getfoto [detik]",
        ".quote [-s] [teks]",
        ".tweet <teks>",
        ".toimg",
        ".tovideo",
        ".ptv / .videonote",
        ".sw [teks/media] (Admin)",
        ".qr <teks>",
        ".calc <soal>",
        ".getpp [@user]",
        ".afk [alasan]",
      ],
    };
  }

  protected buildAudioToolsSection(): MenuSection {
    return {
      title: "*── [ EFEK AUDIO ] ──*",
      items: [
        ".bass",
        ".chipmunk",
        ".slowed",
        ".nightcore",
        ".robot",
        ".reverse",
        ".fast",
        ".deep",
        ".earrape",
        ".smooth",
        ".tomp3",
        ".tovn",
      ],
    };
  }

  protected buildDownloaderSection(): MenuSection {
    return {
      title: "*── [ DOWNLOADER ] ──*",
      items: [
        ".tt / .tiktok <url> (L)",
        ".ig / .instagram <url> (L)",
        ".yt / .ytmp4 <url> (L)",
        ".x <url> (L)",
        ".pin <kata/url> (L)",
        ".facebook / .fb <url> (L)",
        ".threads <url> (L)",
        ".gitclone <url> (L)",
        ".play / .ytmp3 <judul> (L)",
        ".lirik [doc] <judul> (L)",
        ".hd [doc] (L)",
      ],
    };
  }

  protected buildIslamiSection(): MenuSection {
    return {
      title: "*── [ ISLAMI ] ──*",
      items: [
        ".alquran <surah> [ayat]",
        ".jadwalshalat <kota>",
        ".asmaulhusna [1-99]",
        ".ayatkursi",
        ".doaharian [nama]",
        ".niatshalat [waktu]",
        ".dzikir",
        ".hadits [nomor]",
        ".kisahnabi [nama]",
        ".kalenderhijriah [tgl]",
      ],
    };
  }

  protected buildPublicInfoSection(): MenuSection {
    return {
      title: "*── [ INFO & BMKG ] ──*",
      items: [
        ".infogempa [m5|dirasakan|realtime]",
        ".bmkg [status|on|off|provinsi]",
        ".bmkg cuaca [wilayah/pulau]",
        ".infocuaca <kota> [besok]",
        ".cuacabesok <kota>",
        ".pm25 / .bmkg udara [kota]",
        ".satelit [awan|hujan]",
        ".hotspot / .karhutla",
        ".wikipedia <topik>",
        ".translate <bhs> <teks>",
        ".kbbi <kata>",
        ".jarak <kota1>|<kota2>",
        ".githubstalk <user>",
        ".npmsearch <paket>",
        ".whois <domain>",
        ".tinyurl <url>",
      ],
    };
  }

  protected buildDailyUtilitySection(): MenuSection {
    return {
      title: "*── [ UTILITAS HARIAN ] ──*",
      items: [
        ".kurs <jml> <dari> <ke>",
        ".berita [kategori]",
        ".kamusen <kata>",
        ".hitungumur <tgl>",
        ".bmi <kg> <cm>",
        ".diskon <harga> <%>",
        ".splitbill <total> <org>",
        ".random [min] [max]",
        ".pilih <a|b|c>",
        ".acakurutan <a|b|c>",
        ".tim <n> <nama,...>",
        ".countdown <tgl> [acara]",
        ".jamdunia [kota]",
        ".konversi <n> <u1> <u2>",
        ".hitungkata <teks>",
        ".balik <teks>",
        ".kapital <teks>",
        ".kecil <teks>",
        ".mock <teks>",
        ".morse <teks>",
        ".unmorse <sandi>",
        ".biner <teks>",
        ".unbiner <biner>",
        ".base64enc <teks>",
        ".base64dec <b64>",
        ".hash <algo> <teks>",
        ".passgen [panjang]",
        ".uuid",
        ".color <#hex>",
      ],
    };
  }

  protected buildGeekNetworkSection(): MenuSection {
    return {
      title: "*── [ ANIME & GEEK ] ──*",
      items: [
        ".anime <judul>",
        ".manga <judul>",
        ".karakter <nama>",
        ".pokemon <nama/id>",
        ".gamegratis [pc|browser]",
        ".anjing / .dog",
        ".httpcat <kode>",
        ".cekip <ip/domain>",
      ],
    };
  }
}
