import { MenuGameSections } from "./menuGameSections";
import type { MenuSection } from "../menu.types";

export class MenuFunSections extends MenuGameSections {

  protected buildSocialDramaSection(): MenuSection {
    return {
      title: "*[ SOSIAL & GENG ]*",
      items: [
        ".siapa <kalimat>",
        ".paling <sifat>",
        ".pick <1-10> <label>",
        ".jodohgrup",
        ".cekcocok @a @b / <npc>",
        ".ship @a @b / <npc>",
        ".cocoknpc <nama>",
        ".tembaknpc [nama]",
        ".kencan [no/nama]",
        ".nikahnpc [no/nama]",
        ".waifuku [utama <no>]",
        ".waifuslot",
        ".putusnpc <no/nama>",
        ".waifugrup",
        ".kataloggame",
        ".fakta [@anggota]",
        ".ramalan [@anggota]",
        ".zodiak <bintang>",
        ".shio <tahun>",
        ".weton <dd-mm-yyyy>",
        ".beligelar <nama>",
        ".gelar",
        ".hapusgelar",
        ".nikah @anggota [mahar]",
        ".terimanikah",
        ".tolaknikah",
        ".bukunikah [@anggota]",
        ".cerai",
        ".geng <buat|join|top> [Buat: Lv 15 | 24j]",
        ".lelang <buka|info|tutup> [Lv 15 | 24j]",
        ".bid <nominal> [Lv 15 | 24j]",
      ],
    };
  }

  protected buildAnimeRpSection(): MenuSection {
    return {
      title: "*[ ANIME RP SFW ]*",
      items: [
        ".peluk [@anggota]",
        ".tampar [@anggota]",
        ".pat [@anggota]",
        ".bonk [@anggota]",
        ".poke [@anggota]",
        ".pukul [@anggota]",
        ".tendang [@anggota]",
        ".gigit [@anggota]",
        ".cuddle [@anggota]",
        ".highfive [@anggota]",
        ".wink [@anggota]",
        ".wave [@anggota]",
        ".baka [@anggota]",
        ".stare [@anggota]",
        ".yeet [@anggota]",
        ".blush",
        ".cry",
        ".smile",
        ".dance",
        ".smug",
        ".facepalm",
        ".shrug",
        ".thumbsup",
        ".gendong [@anggota]",
        ".suapin [@anggota]",
        ".gandeng [@anggota]",
        ".salaman [@anggota]",
        ".kabedon [@anggota]",
        ".cium [@anggota]",
        ".kecup [@anggota]",
        ".pangku [@anggota]",
        ".gelitik [@anggota]",
        ".tembakdor [@anggota]",
        ".ciumanjauh [@anggota]",
        ".waifu",
        ".husbando",
        ".neko",
        ".kitsune",
      ],
    };
  }

  protected buildPhotoMemeSection(): MenuSection {
    return {
      title: "*[ PHOTO MEME ]*",
      items: [
        ".wanted [@anggota]",
        ".jail [@anggota]",
        ".rip [@anggota]",
        ".triggered [@anggota]",
        ".trash [@anggota]",
        ".clown [@anggota]",
        ".blur",
        ".grayscale / .bw",
        ".invert",
        ".sepia",
        ".pixelate",
        ".mirror / .flip",
        ".rotate [90|180|270]",
        ".circle",
        ".polaroid [teks]",
      ],
    };
  }

  protected buildFunSection(): MenuSection {
    return {
      title: "*[ FUN & JADIAN ]*",
      items: [
        ".apakah <pertanyaan>",
        ".kapankah <pertanyaan>",
        ".rate <hal>",
        ".cekkhodam [@anggota]",
        ".cekhoki [@anggota]",
        ".ceksultan [@anggota]",
        ".cekbucin [@anggota]",
        ".cekganteng [@anggota]",
        ".cekcantik [@anggota]",
        ".cekwibu [@anggota]",
        ".cekpintar [@anggota]",
        ".cekgabut [@anggota]",
        ".cekjones [@anggota]",
        ".ceksadboy [@anggota]",
        ".cekstress [@anggota]",
        ".tembak @anggota",
        ".terima",
        ".tolak",
        ".cekpacar",
        ".putus",
        ".jodoh",
        ".truth",
        ".dare",
        ".alay <teks>",
        ".hilih <teks>",
        ".namaninja <nama>",
        ".readmore <a|b>",
        ".artinama <nama>",
        ".menfess <kode> <pesan>",
      ],
    };
  }

  protected buildLocalFunBankSection(): MenuSection {
    return {
      title: "*[ HIBURAN LOKAL ]*",
      items: [
        ".pantun",
        ".gombal",
        ".jokes / .receh",
        ".faktaunik",
        ".quotes",
        ".motivasi",
        ".bucin",
        ".galau",
        ".bijak",
        ".sindir",
        ".katakata",
        ".bacot",
        ".darkjokes",
        ".tebakreceh",
        ".pickup",
      ],
    };
  }
}
