export interface ZodiakInfo {
  name: string;
  dateRange: string;
  element: string;
  traits: string;
  compatibleWith: string;
  luckyColor: string;
}

export interface ShioInfo {
  year: number;
  shio: string;
  element: string;
  traits: string;
}

export interface WetonInfo {
  dateLabel: string;
  dayName: string;
  pasaran: string;
  wetonLabel: string;
  dayNeptu: number;
  pasaranNeptu: number;
  totalNeptu: number;
  watak: string;
}

export interface CompatibilityResult {
  percentage: number;
  verdict: string;
  bar: string;
}

export interface RamalanResult {
  rezeki: string;
  asmara: string;
  karier: string;
  angkaHoki: number;
  warnaHoki: string;
}

export const ZODIAK_MAP: Record<string, ZodiakInfo> = {
  aries: {
    name: "Aries",
    dateRange: "21 Mar - 19 Apr",
    element: "Api",
    traits: "Berani, spontan, penuh energi, suka memimpin, pantang menyerah.",
    compatibleWith: "Leo, Sagitarius, Gemini",
    luckyColor: "Merah Menyala",
  },
  taurus: {
    name: "Taurus",
    dateRange: "20 Apr - 20 Mei",
    element: "Tanah",
    traits: "Setia, sabar, pekerja keras, suka kenyamanan dan kuliner enak.",
    compatibleWith: "Virgo, Capricorn, Cancer",
    luckyColor: "Hijau Zamrud",
  },
  gemini: {
    name: "Gemini",
    dateRange: "21 Mei - 20 Jun",
    element: "Udara",
    traits: "Cerdas, supel, cepat beradaptasi, jago mencairkan suasana grup.",
    compatibleWith: "Libra, Aquarius, Aries",
    luckyColor: "Kuning Cerah",
  },
  cancer: {
    name: "Cancer",
    dateRange: "21 Jun - 22 Jul",
    element: "Air",
    traits: "Peka, penyayang, protektif pada teman dekat, intuisi kuat.",
    compatibleWith: "Scorpio, Pisces, Taurus",
    luckyColor: "Putih Perak",
  },
  leo: {
    name: "Leo",
    dateRange: "23 Jul - 22 Agu",
    element: "Api",
    traits: "Karismatik, percaya diri, dermawan, suka jadi pusat perhatian.",
    compatibleWith: "Aries, Sagitarius, Libra",
    luckyColor: "Emas",
  },
  virgo: {
    name: "Virgo",
    dateRange: "23 Agu - 22 Sep",
    element: "Tanah",
    traits: "Teliti, perfeksionis, analitis, paling bisa diandalkan saat genting.",
    compatibleWith: "Taurus, Capricorn, Scorpio",
    luckyColor: "Biru Dongker",
  },
  libra: {
    name: "Libra",
    dateRange: "23 Sep - 22 Okt",
    element: "Udara",
    traits: "Adil, diplomatis, estetis, penengah terbaik saat grup ribut.",
    compatibleWith: "Gemini, Aquarius, Leo",
    luckyColor: "Biru Pastel",
  },
  scorpio: {
    name: "Scorpio",
    dateRange: "23 Okt - 21 Nov",
    element: "Air",
    traits: "Misterius, fokus tinggi, setia pada sahabat, daya juang baja.",
    compatibleWith: "Cancer, Pisces, Virgo",
    luckyColor: "Hitam & Merah Marun",
  },
  sagitarius: {
    name: "Sagitarius",
    dateRange: "22 Nov - 21 Des",
    element: "Api",
    traits: "Optimis, humoris, cinta kebebasan, selalu siap diajak jalan.",
    compatibleWith: "Aries, Leo, Aquarius",
    luckyColor: "Ungu",
  },
  capricorn: {
    name: "Capricorn",
    dateRange: "22 Des - 19 Jan",
    element: "Tanah",
    traits: "Ambisius, disiplin, matang, fokus menabung dan membangun masa depan.",
    compatibleWith: "Taurus, Virgo, Pisces",
    luckyColor: "Cokelat Gelap",
  },
  aquarius: {
    name: "Aquarius",
    dateRange: "20 Jan - 18 Feb",
    element: "Udara",
    traits: "Visioner, unik, anti-mainstream, penuh ide liar yang jenius.",
    compatibleWith: "Gemini, Libra, Sagitarius",
    luckyColor: "Biru Elektrik",
  },
  pisces: {
    name: "Pisces",
    dateRange: "19 Feb - 20 Mar",
    element: "Air",
    traits: "Kreatif, empatik, romantis, imajinatif dan lembut hati.",
    compatibleWith: "Cancer, Scorpio, Capricorn",
    luckyColor: "Toska",
  },
};

export const SHIO_LIST = [
  { shio: "Tikus", traits: "Cerdik, gesit mencari peluang, hemat dan penuh strategi." },
  { shio: "Kerbau", traits: "Tangguh, jujur, sabar, dan konsisten sampai target tercapai." },
  { shio: "Macan", traits: "Berani, karismatik, kompetitif, dan berjiwa pemimpin." },
  { shio: "Kelinci", traits: "Halus, diplomatis, beruntung, dan disukai banyak orang." },
  { shio: "Naga", traits: "Ambisius, penuh daya tarik, energik, dan pembawa hoki besar." },
  { shio: "Ular", traits: "Bijaksana, tenang, tajam membaca situasi, dan elegan." },
  { shio: "Kuda", traits: "Bebas, ceria, cepat bertindak, dan semangat pantang padam." },
  { shio: "Kambing", traits: "Kreatif, lembut, penuh empati, dan mencintai kedamaian." },
  { shio: "Monyet", traits: "Humoris, pintar berimprovisasi, serba bisa, dan ramah." },
  { shio: "Ayam", traits: "Disiplin, percaya diri, jujur apa adanya, dan teliti." },
  { shio: "Anjing", traits: "Sangat setia, adil, dapat dipercaya, dan pelindung sejati." },
  { shio: "Babi", traits: "Dermawan, tulus, menikmati hidup, dan magnet rezeki." },
] as const;

export const SHIO_ELEMENTS = ["Logam", "Logam", "Air", "Air", "Kayu", "Kayu", "Api", "Api", "Tanah", "Tanah"] as const;

export const JAVA_DAYS = [
  { name: "Minggu", neptu: 5 },
  { name: "Senin", neptu: 4 },
  { name: "Selasa", neptu: 3 },
  { name: "Rabu", neptu: 7 },
  { name: "Kamis", neptu: 8 },
  { name: "Jumat", neptu: 6 },
  { name: "Sabtu", neptu: 9 },
] as const;

// 1970-01-01 adalah Kamis Wage (index Wage = 3 dalam urutan Legi=0, Pahing=1, Pon=2, Wage=3, Kliwon=4)
// Verifikasi: 1945-08-17 -> hari Jumat, selisih hari dari 1970-01-01 = -8903 hari; ((-8903 + 3) % 5 + 5) % 5 = 0 -> Legi => Jumat Legi!
export const JAVA_PASARAN = [
  { name: "Legi", neptu: 5 },
  { name: "Pahing", neptu: 9 },
  { name: "Pon", neptu: 7 },
  { name: "Wage", neptu: 4 },
  { name: "Kliwon", neptu: 8 },
] as const;

export const MEMBER_FACTS = [
  "Diam-diam sering baca chat grup tanpa balas (sider elit).",
  "Kalau diajak nongkrong bilang OTW padahal baru bangun tidur.",
  "Punya bakat terpendam jadi sultan tapi selalu habis buat jajan kopi.",
  "Sangat diandalkan kalau grup lagi sepi buat lempar stiker random.",
  "Sering bilang 'bentar lagi tidur' jam 10 malam, tapi masih online jam 2 pagi.",
  "Kalau main slot di grup selalu yakin spin berikutnya bakal Super Jackpot.",
  "Diam-diam punya 100+ stiker aib teman di galeri HP.",
  "Tipe orang yang kalau makan mie instan selalu kurang kalau cuma satu bungkus.",
  "Paling cepat muncul begitu ada kata 'traktir' atau 'bansos' di grup.",
  "Auranya tenang di luar, tapi di dalam lagi mikirin mau makan apa nanti malam.",
  "Calon miliarder grup yang tinggal nunggu hoki gacha peti Legendary.",
  "Kalau chat di grup selalu jadi penyeimbang antara waras dan chaos.",
] as const;

export const RAMALAN_REZEKI = [
  "Lancar deras! Coba klaim .daily dan .adventure hari ini.",
  "Ada kejutan rezeki tak terduga dari arah yang tidak disangka.",
  "Stabil dan aman, cocok buat nabung di .atm dulu daripada all-in.",
  "Hoki lagi naik daun! Peluang cuan besar terbuka lebar.",
  "Sedikit boros buat jajan, tapi kebahagiaan tetap nomor satu.",
] as const;

export const RAMALAN_ASMARA = [
  "Ada yang diam-diam memperhatikan chat-mu hari ini.",
  "Komunikasi makin hangat, cocok buat lempar kode tipis-tipis.",
  "Fokus mencintai diri sendiri dulu, jodoh sedang menuju titik temu.",
  "Aura karismamu lagi maksimal, siap-siap banyak yang kepo.",
  "Jangan gengsi menyapa duluan, obrolan seru menanti!",
] as const;

export const RAMALAN_KARIER = [
  "Ide cemerlangmu hari ini bakal diapresiasi banyak orang.",
  "Kerjaan atau tugas numpuk, tapi selesai mulus kalau dikerjakan satu per satu.",
  "Waktu yang tepat buat belajar skill baru atau mulai proyek kecil.",
  "Kolaborasi bareng teman hari ini bawa hasil jauh lebih maksimal.",
] as const;

export const LUCKY_COLORS = [
  "Biru Langit",
  "Emas Sultan",
  "Hijau Mint",
  "Ungu Neon",
  "Hitam Elegan",
  "Merah Marun",
  "Putih Bersih",
  "Oranye Senja",
] as const;
