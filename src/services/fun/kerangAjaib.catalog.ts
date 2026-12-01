export type FunCheckType =
  | "ganteng"
  | "cantik"
  | "bucin"
  | "wibu"
  | "pintar"
  | "gabut"
  | "jones"
  | "sadboy"
  | "stress"
  | "hoki"
  | "sultan";

export interface FunCheckMeta {
  title: string;
  lowComment: string;
  midComment: string;
  highComment: string;
  maxComment: string;
}

export interface KhodamEntry {
  name: string;
  power: string;
  desc: string;
}

export const CHECK_METADATA: Record<FunCheckType, FunCheckMeta> = {
  ganteng: {
    title: "CEK GANTENG",
    lowComment: "Tenang, ganteng itu relatif... mungkin cahayanya aja lagi kurang pas.",
    midComment: "Lumayan manis, cocok jadi menantu idaman tetangga sebelah.",
    highComment: "Aura oppa Korea mulai terpancar, hati-hati banyak yang ngelirik!",
    maxComment: "SPEK DEWA! Lewat depan cermin aja cerminnya langsung insecure!",
  },
  cantik: {
    title: "CEK CANTIK",
    lowComment: "Cantik dari dalam hati itu yang paling penting, tetap semangat!",
    midComment: "Manis dan adem dilihat, bikin suasana grup jadi tenang.",
    highComment: "Pesona bidadari lokal! Sekali senyum langsung bikin salah fokus.",
    maxComment: "CANTIK MAKSIMAL! Filter kamera aja nyerah karena aslinya udah bening!",
  },
  bucin: {
    title: "CEK BUCIN",
    lowComment: "Hati sedingin kulkas Indomaret, susah banget dibikin baper.",
    midComment: "Bucin secukupnya, masih bisa mikir jernih pas lagi sayang.",
    highComment: "Dikasih stiker love dikit aja langsung senyum-senyum sendiri seharian!",
    maxComment: "BUCIN AKUT STADIUM AKHIR! Chat belum dibalas 2 menit udah bikin puisi galau!",
  },
  wibu: {
    title: "CEK WIBU",
    lowComment: "Warga sipil normal, nonton anime cuma pas lewat di FYP.",
    midComment: "Penikmat anime santai, hapal beberapa opening legendaris.",
    highComment: "Kamar penuh poster, tiap ngobrol hampir keceplosan bilang 'nani'!",
    maxComment: "WIBU ELITE! Sudah siap dipanggil isekai sambil bawa bantal waifu!",
  },
  pintar: {
    title: "CEK PINTAR",
    lowComment: "Otak lagi mode hemat baterai, perlu asupan kopi dulu.",
    midComment: "Cukup cerdas dan tanggap, cocok jadi andalan saat main kuis grup.",
    highComment: "IQ di atas rata-rata! Soal matematika aja dilihat kayak soal TK.",
    maxComment: "JENIUS MUTLAK! Einstein pun ikut tepuk tangan lihat skormu hari ini!",
  },
  gabut: {
    title: "CEK GABUT",
    lowComment: "Sok sibuk banget hari ini, jadwal padat kayak CEO.",
    midComment: "Agak senggang, masih sempat scroll chat grup sambil rebahan.",
    highComment: "Tingkat kegabutan tinggi! Sampai ngitungin butiran nasi di piring.",
    maxComment: "RAJA GABUT! Tiap 3 detik buka tutup WA padahal gak ada chat baru!",
  },
  jones: {
    title: "CEK JONES",
    lowComment: "Aura gebetan melimpah, kayaknya bentar lagi bakal ganti status!",
    midComment: "Masih santai menikmati kebebasan jomblo berkualitas.",
    highComment: "Malam minggu ditemani kipas angin dan playlist galau.",
    maxComment: "JONES LEGENDARIS! Notifikasi paling mesra cuma dari operator pulsa!",
  },
  sadboy: {
    title: "CEK SADBOY / GALAU",
    lowComment: "Lagi happy banget hari ini, gak ada kata galau di kamusmu.",
    midComment: "Sedikit mellow pas denger lagu akustik, tapi masih aman terkendali.",
    highComment: "Tatapan kosong ke jendela sambil ngerasa jadi tokoh utama MV sedih.",
    maxComment: "GALAU MAKSIMAL! Lagi hujan dikit langsung nulis caption puitis panjang!",
  },
  stress: {
    title: "CEK TINGKAT STRESS",
    lowComment: "Santai banget hidupmu hari ini, serasa liburan di pantai.",
    midComment: "Ada beban pikiran dikit, tapi masih bisa ketawa di grup.",
    highComment: "Butuh healing segera! Jangan lupa minum air putih dan istirahat.",
    maxComment: "OVERHEAT! Otak udah ngebul, wajib rehat dan jajan enak sekarang juga!",
  },
  hoki: {
    title: "CEK HOKI HARI INI",
    lowComment: "Hati-hati kalau mau .korupsi atau .casino hari ini, lagi rawan apes!",
    midComment: "Keberuntungan standar, cocok buat cari cuan halal dulu.",
    highComment: "Lagi wangi banget! Coba main .bom, .nambang, atau .slot hari ini!",
    maxComment: "HOKI DEWA! Sekali gacha rasanya bakal langsung jackpot semua!",
  },
  sultan: {
    title: "CEK AURA SULTAN",
    lowComment: "Dompet lagi diet ketat, yuk gas .mulung atau .bansos dulu!",
    midComment: "Ekonomi stabil, bisa jajan kopi susu tanpa mikir dua kali.",
    highComment: "Aura bos besar mulai kelihatan! Siap-siap jadi target .pajak warga!",
    maxComment: "SULTAN ABADI! Beli es teh aja rasanya pengen sekalian sama gerobaknya!",
  },
};

export const APAKAH_ANSWERS = [
  "Iya, jelas banget!",
  "Pasti dong, gaskeun!",
  "Besar kemungkinan iya.",
  "Kayaknya sih iya, tapi jangan terlalu yakin dulu.",
  "50:50 nih, tergantung niatmu.",
  "Hmm... coba tanya lagi habis minum es teh.",
  "Kayaknya enggak deh.",
  "Tidak, jangan ngarep terlalu tinggi ya.",
  "Mustahil banget, mending tidur aja.",
  "Menurut Kerang Ajaib: YA, 100%!",
  "Menurut Kerang Ajaib: TIDAK!",
  "Bisa jadi, kalau kamu rajin usaha.",
] as const;

export const KAPAN_ANSWERS = [
  "Hari ini juga, siap-siap!",
  "Besok pagi pas kamu baru bangun tidur.",
  "3 hari lagi, tandai kalendermu!",
  "Minggu depan kalau cuaca mendukung.",
  "Bulan depan pas gajian cair.",
  "Tahun depan... sabar ya!",
  "Sekitar 2 jam lagi dari sekarang.",
  "5 tahun lagi, jangan lupa nabung dulu.",
  "Saat kamu berhenti rebahan dan mulai gerak!",
  "Nanti pas grup ini udah tembus 1 juta pesan.",
  "Malam ini jam 23:59 WIB.",
  "Kapan-kapan kalau semesta lagi mood bagus.",
] as const;

export const KHODAM_LIST: readonly KhodamEntry[] = [
  { name: "Macan Cisewu", power: "SS+", desc: "Senyumnya bikin musuh lupa mau marah." },
  { name: "Kulkas 2 Pintu", power: "A", desc: "Dingin di luar, tapi selalu nyimpen makanan enak di dalam." },
  { name: "Kucing Oren Pemilik Komplek", power: "SSS", desc: "Bar-bar, tidak takut siapapun, selalu menang debat." },
  { name: "Sandal Jepit Putus", power: "C", desc: "Tampak rapuh tapi sakit banget kalau dilempar emak." },
  { name: "Naga Indosiar", power: "SSS+", desc: "Terbang penuh efek CGI dan selalu datang saat momen dramatis." },
  { name: "Tutup Panci Berkarat", power: "B", desc: "Pertahanan tingkat tinggi, suara nyaring kalau jatuh." },
  { name: "Tuyul Mohawk", power: "S", desc: "Gaya punk, ahli berburu recehan di kas grup." },
  { name: "Kipas Angin Maspion", power: "A+", desc: "Bikin adem suasana grup walau tombol nomor 3 udah longgar." },
  { name: "Galon Kosong", power: "B+", desc: "Suaranya nyaring kalau digetok, cocok buat nge-roasting." },
  { name: "Kecoa Terbang", power: "SSS", desc: "Satu kepakan sayap cukup bikin orang terkuat pun kabur." },
  { name: "Batu Baterai ABC", power: "A", desc: "Tahan lama begadang sampai jam 3 pagi." },
  { name: "Bakwan Jagung Hangat", power: "S", desc: "Selalu dicari saat nongkrong, bikin semua orang suka." },
  { name: "Kursi Plastik Kondangan", power: "A+", desc: "Kokoh menopang beban hidup dan gosip grup." },
  { name: "Spion Motor Miring", power: "B", desc: "Suka melirik masa lalu tapi tetap melaju ke depan." },
  { name: "Charger Kendor", power: "C+", desc: "Harus dipepetin di sudut tertentu biar mau jalan." },
  { name: "Cicak Nempel di Dinding", power: "A", desc: "Silent reader sejati, cuma mantau lalu tiba-tiba muncul." },
  { name: "Pecel Lele Lamongan", power: "S+", desc: "Energi malam yang tak pernah mengecewakan." },
  { name: "Kunti Bogel", power: "S", desc: "Ketawanya nular dan sering nongol tengah malam di grup." },
  { name: "Gelas Belimbing", power: "A", desc: "Klasik, legendaris, cocok isi teh manis maupun kopi tubruk." },
  { name: "Helm Bogo Kaca Gelap", power: "A+", desc: "Misterius, anti silau melihat masa depan." },
  { name: "Kerupuk Kaleng Warung", power: "B+", desc: "Renyah, tapi cepat melempem kalau lupa ditutup." },
  { name: "Sapu Lidi Sakti", power: "S", desc: "Ampuh menyapu bersih komentar nyinyir." },
  { name: "Bebek Karet", power: "B", desc: "Imut, bunyi nyaring kalau dipencet, bikin rileks." },
  { name: "Pocong Naik Vespa", power: "SS", desc: "Gerak cepat melintasi timeline chat dengan gaya retro." },
  { name: "Kabel Roll Kusut", power: "B", desc: "Kelihatannya ribet tapi jadi penyelamat saat butuh colokan." },
  { name: "Baskom Hajatan", power: "A", desc: "Selalu pulang bawa berkat dari acara mana saja." },
  { name: "Ayam Jago Jam 3 Pagi", power: "S", desc: "Alarm alami yang bunyinya nggak pernah minta izin." },
  { name: "Es Teh Plastik Ikat Karet", power: "SS", desc: "Sederhana tapi selalu jadi penyemangat hidup." },
  { name: "Kompor Gas Lupa Dimatiin", power: "S+", desc: "Bikin panik seketika tapi bikin orang jadi sigap." },
  { name: "Capybara Santai", power: "SSS", desc: "Tidak peduli drama apa pun, tetap chill 24/7." },
  { name: "Mio Mirza", power: "SS+", desc: "Kecepatan tak tertandingi, melesat duluan sebelum start." },
  { name: "Tahu Bulat Digoreng Dadakan", power: "S+", desc: "Muncul mendadak dengan jingle yang nempel di kepala." },
  { name: "Kambing Guling", power: "SS", desc: "Rebutan warga saat ada momen syukuran." },
  { name: "Garpu Somay", power: "B+", desc: "Kecil-kecil tajam, jago menusuk fakta." },
  { name: "Guling Kempes", power: "A", desc: "Meski tipis tetap paling nyaman dipeluk pas hujan." },
  { name: "Lampu Disko Angkot", power: "S", desc: "Meriah terus walau keadaan lagi macet." },
  { name: "Kaleng Khong Guan Isi Rengginang", power: "SS+", desc: "Ahli plot twist! Penampilan menipu, isinya tak terduga." },
  { name: "Botol Marjan Lebaran", power: "A+", desc: "Ikonik, cuma muncul di momen spesial." },
  { name: "Tukang Parkir Gaib", power: "SSS", desc: "Pas datang gak kelihatan, pas mau pergi tiba-tiba ada di belakang." },
  { name: "WiFi Tetangga", power: "S", desc: "Sinyalnya timbul tenggelam tapi selalu diharapkan." },
];
