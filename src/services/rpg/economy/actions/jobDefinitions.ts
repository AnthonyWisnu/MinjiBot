import type { RpgJobType } from "./rpgEconomy.constants";

export interface JobDefinition {
  title: string;
  minLevel: number;
  minMoney: number;
  maxMoney: number;
  xp: number;
  rareChance: number;
  rareMinMoney: number;
  rareMaxMoney: number;
  rareXp: number;
  stories: readonly string[];
  rareStories: readonly string[];
}

export const JOB_DEFINITIONS: Record<RpgJobType, JobDefinition> = {
  mulung: {
    title: "MULUNG",
    minLevel: 1,
    minMoney: 8_000,
    maxMoney: 15_000,
    xp: 40,
    rareChance: 0.08,
    rareMinMoney: 20_000,
    rareMaxMoney: 25_000,
    rareXp: 85,
    stories: [
      "Mengumpulkan kardus bekas dan botol plastik di gang belakang",
      "Menemukan tumpukan kaleng minuman sisa acara warga",
      "Menjual besi tua dan kabel bekas ke pengepul",
      "Memulung koran bekas dan botol kaca di pinggir pasar",
    ],
    rareStories: [
      "HOKI! Menemukan jam tangan antik di tumpukan barang bekas dan laku mahal",
      "JACKPOT MULUNG! Menemukan dompet tanpa pemilik berisi uang tunai utuh",
    ],
  },
  kerja: {
    title: "KERJA SERABUTAN",
    minLevel: 10,
    minMoney: 15_000,
    maxMoney: 30_000,
    xp: 90,
    rareChance: 0.1,
    rareMinMoney: 35_000,
    rareMaxMoney: 50_000,
    rareXp: 170,
    stories: [
      "Lembur memperbaiki bug server yang error jam 2 pagi",
      "Jadi barista kafe dan berhasil bikin latte art estetik",
      "Mengantar 40 paket COD tanpa satupun yang dibatalkan",
      "Bantu jaga warnet sambil nyambi edit desain poster",
      "Jadi tukang parkir minimarket pas jam gajian",
    ],
    rareStories: [
      "BONUS PROYEK! Klien puas berat dan langsung transfer uang tip dadakan",
      "PROMOSI KILAT! Bos lagi senang dan bagi-bagi bonus kinerja ekstra",
    ],
  },
  ojek: {
    title: "NGOJEK ONLINE",
    minLevel: 5,
    minMoney: 12_000,
    maxMoney: 22_000,
    xp: 65,
    rareChance: 0.1,
    rareMinMoney: 25_000,
    rareMaxMoney: 35_000,
    rareXp: 125,
    stories: [
      "Mengantar penumpang terburu-buru mengejar kereta pagi",
      "Dapat orderan makanan jarak jauh saat gerimis dengan ongkir tinggi",
      "Narik 5 penumpang berturut-turut tanpa kena macet",
      "Mengantar paket dokumen penting lintas kota dengan selamat",
    ],
    rareStories: [
      "PENUMPANG SULTAN! Dapat bintang 5 plus uang tip tebal berlipat",
      "ORDERAN VIP! Borong antar rombongan acara dan dibayar tunai dobel",
    ],
  },
  nambang: {
    title: "NAMBANG MINERAL",
    minLevel: 30,
    minMoney: 30_000,
    maxMoney: 65_000,
    xp: 180,
    rareChance: 0.12,
    rareMinMoney: 80_000,
    rareMaxMoney: 120_000,
    rareXp: 320,
    stories: [
      "Menambang bijih besi dan batu bara dari gua dalam",
      "Menemukan bongkahan tembaga dan perak berkualitas tinggi",
      "Menggali urat batu giok hijau di lereng bukit",
      "Mengangkut satu gerobak penuh kristal kuarsa murni",
    ],
    rareStories: [
      "RARE DROP: BERLIAN BIRU! Langsung dibeli kolektor dengan harga fantastis",
      "RARE DROP: BONGKAHAN EMAS 24 KARAT! Satu gua langsung heboh",
    ],
  },
  berburu: {
    title: "BERBURU DI HUTAN",
    minLevel: 22,
    minMoney: 25_000,
    maxMoney: 55_000,
    xp: 150,
    rareChance: 0.12,
    rareMinMoney: 65_000,
    rareMaxMoney: 100_000,
    rareXp: 270,
    stories: [
      "Berhasil menangkap rusa liar di pinggir lembah",
      "Memburu babi hutan besar dan menjual hasil buruan ke pasar",
      "Menangkap ayam hutan dan kelinci liar dengan perangkap jitu",
      "Menaklukkan serigala gunung yang meresahkan warga desa",
    ],
    rareStories: [
      "RARE CATCH: HARIMAU EMAS LEGENDARIS! Hadiah buruan tembus angka sultan",
      "RARE CATCH: TELUR NAGA LANGKA! Kolektor langsung bayar tunai tanpa nawar",
    ],
  },
  mancing: {
    title: "MANCING MANIA",
    minLevel: 16,
    minMoney: 20_000,
    maxMoney: 45_000,
    xp: 120,
    rareChance: 0.1,
    rareMinMoney: 50_000,
    rareMaxMoney: 75_000,
    rareXp: 230,
    stories: [
      "Strike ikan kakap merah besar di spot karang tengah",
      "Menarik ikan tuna sirip kuning seberat 18 kg",
      "Dapat 1 ember penuh lele jumbo dan gurame segar",
      "Memancing udang lobster segar di pinggir teluk",
    ],
    rareStories: [
      "MONSTER STRIKE: MEGALODON PURBA! Pelelangan ikan langsung pecah rekor",
      "GOLDEN CATCH: IKAN ARWANA SUPER RED! Langsung diborong juragan",
    ],
  },
};
