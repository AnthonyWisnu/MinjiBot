export type GachaRarity = "R" | "SR" | "SSR" | "UR";

export interface GachaCardSpec {
  id: string;
  serial: string;
  name: string;
  subtitle: string;
  rarity: GachaRarity;
  power: number;
  quote: string;
  duplicateCashback: bigint;
}

export const GACHA_PULL_PRICE = 1_000_000n;

export const GACHA_CARDS: readonly GachaCardSpec[] = [
  // R (55% rate) - 8 cards
  {
    id: "r_sider_handal",
    serial: "001",
    name: "Sider Berbakat",
    subtitle: "Penjaga Read-Only",
    rarity: "R",
    power: 120,
    quote: "Online terus tapi cuma baca doang.",
    duplicateCashback: 150_000n,
  },
  {
    id: "r_tukang_kopi",
    serial: "002",
    name: "Barista Angkringan",
    subtitle: "Kopi Sachet Expert",
    rarity: "R",
    power: 135,
    quote: "Begadang demi push rank sampe subuh.",
    duplicateCashback: 150_000n,
  },
  {
    id: "r_ojol_ngebut",
    serial: "003",
    name: "Driver Ojol Turbo",
    subtitle: "Raja Jalan Pintas",
    rarity: "R",
    power: 150,
    quote: "Sesuai titik ya kak, jangan geser.",
    duplicateCashback: 150_000n,
  },
  {
    id: "r_pemburu_wifi",
    serial: "004",
    name: "Pemburu WiFi Gratis",
    subtitle: "Pencari Sinyal 5 Bar",
    rarity: "R",
    power: 145,
    quote: "Mas, password WiFi-nya apa ya?",
    duplicateCashback: 150_000n,
  },
  {
    id: "r_anak_indomie",
    serial: "005",
    name: "Chef Mie Instan",
    subtitle: "Telur Setengah Matang",
    rarity: "R",
    power: 160,
    quote: "Satu kurang, dua kebanyakan.",
    duplicateCashback: 150_000n,
  },
  {
    id: "r_kolektor_stiker",
    serial: "006",
    name: "Kolektor Stiker Aib",
    subtitle: "Arsiparis Tongkrongan",
    rarity: "R",
    power: 170,
    quote: "Semua muka kaget sudah aman di galeri.",
    duplicateCashback: 150_000n,
  },
  {
    id: "r_tukang_tidur",
    serial: "007",
    name: "Juara Tidur Siang",
    subtitle: "Alarm Hanyalah Hiasan",
    rarity: "R",
    power: 155,
    quote: "Lima menit lagi, beneran deh.",
    duplicateCashback: 150_000n,
  },
  {
    id: "r_kucing_oren",
    serial: "008",
    name: "Kucing Oren Barbar",
    subtitle: "Penguasa Gang Sebelah",
    rarity: "R",
    power: 180,
    quote: "Tidak ada rasa takut, hanya gaspol.",
    duplicateCashback: 150_000n,
  },
  // SR (30% rate) - 6 cards
  {
    id: "sr_admin_galak",
    serial: "009",
    name: "Admin Grup Tegas",
    subtitle: "Pemegang Tombol Kick",
    rarity: "SR",
    power: 320,
    quote: "Share link sembarangan langsung auto terbang.",
    duplicateCashback: 400_000n,
  },
  {
    id: "sr_trader_santai",
    serial: "010",
    name: "Trader Lilin Hijau",
    subtitle: "Beli Pucuk Jual Bawah",
    rarity: "SR",
    power: 350,
    quote: "Tenang, ini cuma koreksi sehat.",
    duplicateCashback: 400_000n,
  },
  {
    id: "sr_bandar_slot",
    serial: "011",
    name: "Bandar Dadu Legendaris",
    subtitle: "Master Probabilitas",
    rarity: "SR",
    power: 380,
    quote: "All-in sekarang, nangis belakangan.",
    duplicateCashback: 400_000n,
  },
  {
    id: "sr_sepuh_coding",
    serial: "012",
    name: "Sepuh Bug Hunter",
    subtitle: "Deploy Jumat Sore",
    rarity: "SR",
    power: 410,
    quote: "Di laptop saya jalan kok.",
    duplicateCashback: 400_000n,
  },
  {
    id: "sr_wibu_elit",
    serial: "013",
    name: "Wibu Terhormat",
    subtitle: "Penjaga Lore Anime",
    rarity: "SR",
    power: 390,
    quote: "Manga-nya jauh lebih bagus bro.",
    duplicateCashback: 400_000n,
  },
  {
    id: "sr_juragan_kos",
    serial: "014",
    name: "Ibu Kos Berwibawa",
    subtitle: "Penagih Tanggal Satu",
    rarity: "SR",
    power: 430,
    quote: "Halo dek, kosan bulan ini belum ya.",
    duplicateCashback: 400_000n,
  },
  // SSR (12% rate) - 4 cards
  {
    id: "ssr_sultan_minji",
    serial: "015",
    name: "Sultan Pemilik Pulau",
    subtitle: "Saldo Tak Terbatas",
    rarity: "SSR",
    power: 680,
    quote: "Uang bukan masalah, yang penting rame.",
    duplicateCashback: 1_200_000n,
  },
  {
    id: "ssr_naga_emas",
    serial: "016",
    name: "Naga Kawah Emas",
    subtitle: "Penjaga Harta RPG",
    rarity: "SSR",
    power: 720,
    quote: "Hanya petualang terkuat yang selamat.",
    duplicateCashback: 1_200_000n,
  },
  {
    id: "ssr_raja_bursa",
    serial: "017",
    name: "Paus Bursa Saham",
    subtitle: "Penggerak Pasar IDX",
    rarity: "SSR",
    power: 750,
    quote: "Sekali borong langsung auto ARA.",
    duplicateCashback: 1_200_000n,
  },
  {
    id: "ssr_detektif_uc",
    serial: "018",
    name: "Master Undercover",
    subtitle: "Raja Bluffing Grup",
    rarity: "SSR",
    power: 710,
    quote: "Percaya aku, bukan aku impostor-nya.",
    duplicateCashback: 1_200_000n,
  },
  // UR (3% rate) - 2 cards
  {
    id: "ur_minji_divine",
    serial: "019",
    name: "Minji Sovereign AI",
    subtitle: "Entitas Tertinggi Bot",
    rarity: "UR",
    power: 999,
    quote: "Seluruh server dan takdir ada di genggamanku.",
    duplicateCashback: 2_800_000n,
  },
  {
    id: "ur_emperor_sultan",
    serial: "020",
    name: "Kaisar Triliuner",
    subtitle: "Penguasa Absolut Ekonomi",
    rarity: "UR",
    power: 980,
    quote: "Membeli grup beserta isinya tanpa berkedip.",
    duplicateCashback: 2_800_000n,
  },
] as const;

export const GACHA_CARD_MAP = new Map<string, GachaCardSpec>(
  GACHA_CARDS.map((card) => [card.id, card]),
);

export function rollGachaCard(randomValue: number = Math.random()): GachaCardSpec {
  const r = Math.max(0, Math.min(0.999999, randomValue));
  let rarity: GachaRarity;
  if (r < 0.03) {
    rarity = "UR";
  } else if (r < 0.15) {
    rarity = "SSR";
  } else if (r < 0.45) {
    rarity = "SR";
  } else {
    rarity = "R";
  }

  const pool = GACHA_CARDS.filter((c) => c.rarity === rarity);
  const index = Math.floor(Math.random() * pool.length);
  const fallback: GachaCardSpec = {
    id: "r_sider_handal",
    serial: "001",
    name: "Sider Berbakat",
    subtitle: "Penjaga Read-Only",
    rarity: "R",
    power: 120,
    quote: "Online terus tapi cuma baca doang.",
    duplicateCashback: 150_000n,
  };
  return pool[index] ?? GACHA_CARDS[0] ?? fallback;
}
