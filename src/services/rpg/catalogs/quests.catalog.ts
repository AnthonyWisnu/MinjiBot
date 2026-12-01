export interface DailyQuestSpec {
  id: "absen_harian" | "pekerja_keras" | "warga_aktif" | "bonus_semua";
  title: string;
  description: string;
  rewardMoney: bigint;
  rewardLimit: number;
  rewardXp: number;
}

export const DAILY_QUEST_SPECS: readonly DailyQuestSpec[] = [
  {
    id: "absen_harian",
    title: "Absen Harian",
    description: "Klaim .daily hari ini",
    rewardMoney: 50_000n,
    rewardLimit: 0,
    rewardXp: 250,
  },
  {
    id: "pekerja_keras",
    title: "Pekerja Keras",
    description: "Lakukan minimal 2 aksi RPG hari ini (.kerja/.nambang/.adventure/dll)",
    rewardMoney: 70_000n,
    rewardLimit: 1,
    rewardXp: 350,
  },
  {
    id: "warga_aktif",
    title: "Warga Tongkrongan",
    description: "Aktif chat di grup hari ini (min. 5 pesan) atau punya investasi/aset",
    rewardMoney: 60_000n,
    rewardLimit: 0,
    rewardXp: 300,
  },
  {
    id: "bonus_semua",
    title: "Sapubersih Misi",
    description: "Selesaikan ketiga misi harian di atas",
    rewardMoney: 120_000n,
    rewardLimit: 2,
    rewardXp: 700,
  },
] as const;

export interface AchievementSpec {
  id: string;
  badge: string;
  title: string;
  requirement: string;
  rewardMoney: bigint;
  rewardLimit: number;
  rewardXp: number;
}

export const ACHIEVEMENT_SPECS: readonly AchievementSpec[] = [
  {
    id: "jutawan",
    badge: "[JUTAWAN]",
    title: "Jutawan Grup",
    requirement: "Total kekayaan (Dompet+Bank+Deposito) >= Rp 25 Juta",
    rewardMoney: 150_000n,
    rewardLimit: 1,
    rewardXp: 350,
  },
  {
    id: "miliarder",
    badge: "[MILIARDER]",
    title: "Miliarder Tongkrongan",
    requirement: "Total kekayaan (Dompet+Bank+Deposito) >= Rp 1 Miliar",
    rewardMoney: 2_500_000n,
    rewardLimit: 2,
    rewardXp: 1_200,
  },
  {
    id: "triliuner",
    badge: "[TRILIUNER]",
    title: "Crazy Rich Triliuner",
    requirement: "Total kekayaan (Dompet+Bank+Deposito) >= Rp 1 Triliun",
    rewardMoney: 5_000_000n,
    rewardLimit: 3,
    rewardXp: 2_500,
  },
  {
    id: "petualang",
    badge: "[PETUALANG]",
    title: "Petualang Tangguh",
    requirement: "Mencapai Level 5 ke atas (.levelup)",
    rewardMoney: 100_000n,
    rewardLimit: 1,
    rewardXp: 250,
  },
  {
    id: "legenda_xp",
    badge: "[EPIC+]",
    title: "Sepuh Berpengalaman",
    requirement: "Mencapai Rank Epic (40.000+ XP)",
    rewardMoney: 600_000n,
    rewardLimit: 2,
    rewardXp: 600,
  },
  {
    id: "juragan_properti",
    badge: "[JURAGAN]",
    title: "Juragan Properti",
    requirement: "Memiliki minimal 3 unit properti",
    rewardMoney: 250_000n,
    rewardLimit: 1,
    rewardXp: 400,
  },
  {
    id: "investor_bursa",
    badge: "[INVESTOR]",
    title: "Investor Bursa",
    requirement: "Memiliki saham (.belisaham) atau kripto (.crypto)",
    rewardMoney: 150_000n,
    rewardLimit: 1,
    rewardXp: 300,
  },
  {
    id: "kolektor_kartu",
    badge: "[KOLEKTOR]",
    title: "Kolektor Kartu",
    requirement: "Mengoleksi minimal 5 kartu gacha unik",
    rewardMoney: 300_000n,
    rewardLimit: 2,
    rewardXp: 450,
  },
  {
    id: "raja_kartu_ur",
    badge: "[UR HUNTER]",
    title: "Pemburu Kartu Ultra Rare",
    requirement: "Mendapatkan minimal 1 kartu tier UR (.gachakartu)",
    rewardMoney: 1_500_000n,
    rewardLimit: 3,
    rewardXp: 1_000,
  },
  {
    id: "pasangan_sah",
    badge: "[SAH]",
    title: "Pasangan Resmi Grup",
    requirement: "Menikah secara resmi lewat .nikah",
    rewardMoney: 200_000n,
    rewardLimit: 1,
    rewardXp: 300,
  },
  {
    id: "sultan_berkelas",
    badge: "[GELAR]",
    title: "Sultan Bergelar",
    requirement: "Memiliki gelar custom lewat .beligelar",
    rewardMoney: 200_000n,
    rewardLimit: 1,
    rewardXp: 300,
  },
  {
    id: "aktif_grup",
    badge: "[RAMAI]",
    title: "Penghidup Suasana",
    requirement: "Mengirim minimal 100 pesan di grup",
    rewardMoney: 120_000n,
    rewardLimit: 1,
    rewardXp: 350,
  },
] as const;
