import { MenuGameSections } from "./menuGameSections";
import type { MenuSection } from "../menu.types";

export class MenuFunSections extends MenuGameSections {

  protected buildSocialDramaSection(): MenuSection {
    return {
      title: "*── [ SOSIAL & GENG ] ──*",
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
        ".fakta [@user]",
        ".ramalan [@user]",
        ".zodiak <bintang>",
        ".shio <tahun>",
        ".weton <dd-mm-yyyy>",
        ".beligelar <nama>",
        ".gelar",
        ".hapusgelar",
        ".nikah @user [mahar]",
        ".terimanikah",
        ".tolaknikah",
        ".bukunikah [@user]",
        ".cerai",
        ".geng <buat|join|top> [Buat: Lv 15 | 24j]",
        ".lelang <buka|info|tutup> [Lv 15 | 24j]",
        ".bid <nominal> [Lv 15 | 24j]",
      ],
    };
  }

  protected buildAnimeRpSection(): MenuSection {
    return {
      title: "*── [ ANIME RP SFW ] ──*",
      items: [
        ".peluk [@user]",
        ".tampar [@user]",
        ".pat [@user]",
        ".bonk [@user]",
        ".poke [@user]",
        ".pukul [@user]",
        ".tendang [@user]",
        ".gigit [@user]",
        ".cuddle [@user]",
        ".highfive [@user]",
        ".wink [@user]",
        ".wave [@user]",
        ".baka [@user]",
        ".stare [@user]",
        ".yeet [@user]",
        ".blush",
        ".cry",
        ".smile",
        ".dance",
        ".smug",
        ".facepalm",
        ".shrug",
        ".thumbsup",
        ".gendong [@user]",
        ".suapin [@user]",
        ".gandeng [@user]",
        ".salaman [@user]",
        ".kabedon [@user]",
        ".cium [@user]",
        ".kecup [@user]",
        ".pangku [@user]",
        ".gelitik [@user]",
        ".tembakdor [@user]",
        ".ciumanjauh [@user]",
        ".waifu",
        ".husbando",
        ".neko",
        ".kitsune",
      ],
    };
  }

  protected buildPhotoMemeSection(): MenuSection {
    return {
      title: "*── [ PHOTO MEME ] ──*",
      items: [
        ".wanted [@user]",
        ".jail [@user]",
        ".rip [@user]",
        ".triggered [@user]",
        ".trash [@user]",
        ".clown [@user]",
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
      title: "*── [ FUN & JADIAN ] ──*",
      items: [
        ".apakah <pertanyaan>",
        ".kapankah <pertanyaan>",
        ".rate <hal>",
        ".cekkhodam [@user]",
        ".cekhoki [@user]",
        ".ceksultan [@user]",
        ".cekbucin [@user]",
        ".cekganteng [@user]",
        ".cekcantik [@user]",
        ".cekwibu [@user]",
        ".cekpintar [@user]",
        ".cekgabut [@user]",
        ".cekjones [@user]",
        ".ceksadboy [@user]",
        ".cekstress [@user]",
        ".tembak @user",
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
      title: "*── [ HIBURAN LOKAL ] ──*",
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
