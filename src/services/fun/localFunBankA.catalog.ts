export type LocalFunCategory =
  | "pantun"
  | "gombal"
  | "jokes"
  | "faktaunik"
  | "quotes"
  | "motivasi"
  | "bucin"
  | "galau"
  | "bijak"
  | "sindir"
  | "katakata"
  | "bacot"
  | "darkjokes"
  | "tebakreceh"
  | "pickup";

export interface LocalFunCategoryMeta {
  id: LocalFunCategory;
  title: string;
  entries: readonly string[];
}

export type LocalFunCategoryPartA =
  | "pantun"
  | "gombal"
  | "jokes"
  | "faktaunik"
  | "quotes"
  | "motivasi"
  | "bucin"
  | "galau";

export const LOCAL_FUN_BANKS_PART_A: Record<LocalFunCategoryPartA, LocalFunCategoryMeta> = {
  pantun: {
    id: "pantun",
    title: "PANTUN TONGKRONGAN",
    entries: [
      "Ikan hiu makan tomat,\nI love you so much, semangat!",
      "Ke pasar beli kedondong,\nGrup sepi amat, pada nongol dong.",
      "Minum kopi di pinggir kali,\nDompet tipis tapi gaya selangit sekali.",
      "Jalan-jalan ke Kota Baru,\nJangan lupa beli pepaya.\nBiar dompet lagi pilu,\nTetap gas .kerja biar kaya.",
      "Makan bakso pakai cuka,\nSambil duduk lihat senja.\nBuat apa terus terluka,\nMending ngopi sambil ketawa.",
      "Beli duren di pasar malam,\nPulangnya hujan deras banget.\nMeski saldo tinggal recehan,\nTetap optimis hati hangat.",
      "Buah mangga buah kedondong,\nYang baca ini traktir kopi dong.",
      "Naik motor kehabisan bensin,\nDorong pelan sampai bengkel.\nJangan suka jadi sider dingin,\nIkut nimbrung biar gak kesel.",
      "Pagi-pagi makan ketupat,\nJangan lupa pakai rendang.\nKalau niat sudah bulat,\nGaji pasti datang bertandang.",
      "Burung pipit terbang ke awan,\nHinggap sebentar di pohon jati.\nBeruntung punya banyak kawan,\nHari berat terasa ringan di hati.",
      "Masak mie pakai telur mata sapi,\nDitambah cabai biar terasa pedas.\nHidup memang penuh teka-teki,\nYang penting jangan lupa bernapas.",
      "Main layangan putus benangnya,\nJatuh tepat di atas genteng.\nBiar tanggal tua melanda,\nTetap gaya biar makin ganteng.",
      "Beli sepatu di toko sebelah,\nWarnanya biru kelihatan keren.\nKalau capek boleh istirahatlah,\nAsal jangan menyerah sebelum panen.",
      "Air jernih di dalam telaga,\nBanyak ikan berenang ria.\nBiar jarak memisahkan kita,\nDi grup ini tetap ceria.",
      "Anak ayam turun sepuluh,\nMati satu tinggal sembilan.\nJangan tunggu hari jadi keruh,\nYuk semangat kejar impian.",
      "Pergi memancing dapat ikan lele,\nDigoreng garing pakai sambal terasi.\nBiar kadang hidup terasa sepele,\nTetap syukuri setiap hari.",
    ],
  },
  gombal: {
    id: "gombal",
    title: "GOMBALAN MAUT",
    entries: [
      "Kamu tahu gak bedanya kamu sama WiFi? Kalau WiFi nyambung ke HP, kalau kamu nyambung ke hati.",
      "Aku bukan fotografer, tapi aku bisa lihat masa depan kita berdua dengan jelas.",
      "Kalau mencintaimu itu pekerjaan, kayaknya aku gak pernah butuh hari libur.",
      "Kamu itu kayak charger original, bikin hariku penuh lagi dalam sekejap.",
      "Boleh pinjam peta gak? Soalnya aku tersesat tiap kali lihat senyummu.",
      "Kopi paling manis di dunia tetap kalah sama sapaan pagimu.",
      "Kamu bukan Google, tapi semua yang aku cari ada di kamu.",
      "Katanya gravitasi narik benda ke bumi, kok aku malah ketariknya ke kamu terus?",
      "Kalau ada lomba bikin nyaman, kamu pasti langsung juara umum tanpa tanding.",
      "Kamu kayak notif gajian, selalu ditunggu dan langsung bikin senyum.",
      "Di kamusku huruf abjad cuma sampai U, soalnya aku gak bisa jauh dari U.",
      "Seandainya waktu bisa di-pause, aku mau berhenti pas lagi ngobrol sama kamu.",
      "Hujan di luar bikin dingin, tapi chat dari kamu langsung bikin adem di hati.",
      "Kamu itu kayak musik favorit, diputar tiap hari gak pernah bikin bosan.",
      "Aku gak butuh kompas, asal arahnya ke kamu pasti gak bakal salah jalan.",
      "Senyummu tuh curang, sekali lihat langsung bikin lupa semua tugas.",
    ],
  },
  jokes: {
    id: "jokes",
    title: "JOKES RECEH",
    entries: [
      "Kenapa ayam kalau berkokok matanya merem? Karena sudah hafal liriknya.",
      "Gajah apa yang belalainya pendek? Gajah pesek.",
      "Kenapa ikan gak bisa hidup di darat? Karena di darat gak ada air, nanti seret.",
      "Pintu apa yang didorong sepuluh orang gak bakal kebuka? Pintu yang ada tulisannya TARIK.",
      "Kenapa komputer kalau dingin suka sakit? Karena kebanyakan buka Windows.",
      "Hewan apa yang paling sopan? Kutu, soalnya selalu di atas kepala tapi gak pernah nyuruh.",
      "Buah apa yang selalu bikin khawatir? Buah-aya (bahaya).",
      "Kenapa tukang bakso bawa mangkok? Kalau bawa kasur nanti dikira mau pindah rumah.",
      "Benda apa yang kalau dipotong malah jadi panjang? Jalanan (potong jalan).",
      "Kenapa kucing gak pernah kalah main petak umpet? Soalnya dia jago ngumpet di balik 'meong'.",
      "Sayur apa yang pintar nyanyi? Kol-play.",
      "Kenapa matahari tenggelam? Karena gak bisa berenang.",
      "Sabun apa yang paling genit? Sabun colek.",
      "Kenapa sepeda gak bisa berdiri sendiri? Karena dia 'two-tired' (terlalu lelah).",
      "Makanan apa yang paling cepat? Mi instan, belum dimasak aja namanya sudah instan.",
      "Kenapa lemari es dingin? Kalau panas namanya oven.",
    ],
  },
  faktaunik: {
    id: "faktaunik",
    title: "FAKTA UNIK DUNIA",
    entries: [
      "Madu murni hampir tidak pernah basi. Arkeolog pernah menemukan madu berusia lebih dari 3.000 tahun di makam Mesir yang masih layak konsumsi.",
      "Gurita memiliki 3 jantung, 9 otak (1 pusat dan 8 di tiap tentakel), dan darah berwarna biru berbasis tembaga.",
      "Satu hari di planet Venus (243 hari Bumi) lebih lama daripada satu tahunnya sendiri (225 hari Bumi).",
      "Pisang secara botani termasuk kategori buah beri (berry), sedangkan stroberi sebenarnya bukan berry sejati.",
      "Sidik jari koala sangat mirip dengan sidik jari manusia, bahkan sulit dibedakan di bawah mikroskop.",
      "Hiu sudah ada di Bumi lebih lama daripada pohon dan cincin planet Saturnus.",
      "Jantung paus biru bisa sebesar mobil kecil dan detaknya dapat terdengar dari jarak lebih dari 3 kilometer di bawah laut.",
      "Indonesia adalah negara kepulauan terbesar di dunia dengan lebih dari 17.000 pulau.",
      "Air panas dalam kondisi tertentu bisa membeku lebih cepat daripada air dingin, fenomena ini disebut Efek Mpemba.",
      "Otak manusia menghasilkan daya listrik sekitar 20 watt, cukup untuk menyalakan lampu LED kecil.",
      "Menara Eiffel bisa bertambah tinggi hingga 15 cm saat musim panas karena pemuaian logam besi.",
      "Kuda laut adalah satu-satunya spesies ikan di mana pejantannya yang mengandung dan melahirkan anak.",
      "Burung kolibri adalah satu-satunya burung yang dapat terbang mundur dengan stabil.",
      "Suara tidak dapat merambat di ruang hampa luar angkasa karena tidak ada medium udara untuk menggetarkan gelombang.",
      "Cahaya Matahari membutuhkan waktu sekitar 8 menit 20 detik untuk sampai ke permukaan Bumi.",
      "Komodo di Indonesia memiliki indra penciuman super tajam dan dapat mencium aroma mangsa dari jarak beberapa kilometer.",
    ],
  },
  quotes: {
    id: "quotes",
    title: "QUOTES PILIHAN",
    entries: [
      "Konsistensi kecil setiap hari mengalahkan semangat besar yang hanya bertahan semalam.",
      "Jangan menunggu sempurna untuk memulai; mulailah agar perlahan menjadi sempurna.",
      "Waktu terbaik menanam pohon adalah dua puluh tahun lalu. Waktu terbaik kedua adalah hari ini.",
      "Orang tenang dalam badai bukan karena tidak takut, melainkan karena ia percaya pada kemudi hidupnya.",
      "Bukan seberapa cepat kamu melangkah, melainkan seberapa teguh kamu tidak berhenti.",
      "Ilmu tanpa tindakan seperti perahu tanpa dayung; indah dipandang tapi tak membawamu ke seberang.",
      "Kegagalan bukan lawan dari keberhasilan, melainkan batu pijakan menuju keberhasilan.",
      "Hargai prosesmu sendiri. Setiap bunga mekar di musimnya masing-masing.",
      "Berbicara itu mudah, mendengarkan dengan sungguh-sungguh adalah seni yang langka.",
      "Hal besar selalu lahir dari keberanian mengambil langkah pertama yang kecil.",
      "Jangan biarkan hari kemarin menyita terlalu banyak ruang untuk hari ini.",
      "Kebaikan yang kamu tanam diam-diam akan kembali menemuimu di saat yang paling tepat.",
      "Pikiran yang tenang adalah senjata terbaik saat menghadapi masalah rumit.",
      "Fokus pada apa yang bisa kamu kendalikan, lepaskan apa yang di luar jangkauanmu.",
      "Kualitas hidupmu sangat ditentukan oleh kualitas kebiasaan harianmu.",
      "Belajarlah dari semua orang, tapi tetap jadi versi terbaik dari dirimu sendiri.",
    ],
  },
  motivasi: {
    id: "motivasi",
    title: "MOTIVASI HARIAN",
    entries: [
      "Hari ini mungkin berat, tapi ingat: kamu sudah melewati 100% hari terberatmu sebelumnya.",
      "Satu langkah maju hari ini jauh lebih berarti daripada seribu rencana yang hanya ada di kepala.",
      "Lelah itu wajar. Istirahat sebentar, minum air, lalu lanjutkan lagi pelan-pelan.",
      "Kamu tidak harus hebat untuk memulai, tapi kamu harus memulai untuk menjadi hebat.",
      "Progres sekecil apa pun tetap progres. Jangan remehkan usaha harianmu.",
      "Versi dirimu di masa depan sedang berterima kasih atas kerja kerasmu hari ini.",
      "Kalau rencana A gagal, ingat masih ada 25 huruf lagi di alfabet.",
      "Disiplin adalah memilih apa yang paling kamu inginkan daripada apa yang kamu inginkan sesaat.",
      "Jangan bandingkan bab 1 hidupmu dengan bab 20 hidup orang lain.",
      "Setiap ahli dulunya adalah pemula yang memilih untuk tidak menyerah.",
      "Tantangan besar hadir bukan untuk menjatuhkanmu, tapi untuk menaikkan levelmu.",
      "Tutup telinga dari keraguan, buka mata untuk peluang yang ada di depanmu.",
      "Keberuntungan sering kali hanyalah persiapan yang bertemu dengan kesempatan.",
      "Percaya pada prosesmu; hasil besar jarang datang secara instan.",
      "Mulai dari tempatmu berada, gunakan apa yang kamu punya, lakukan yang terbaik yang kamu bisa.",
      "Semangat! Hari baru adalah kesempatan baru untuk menang lebih baik dari kemarin.",
    ],
  },
  bucin: {
    id: "bucin",
    title: "MODE BUCIN",
    entries: [
      "Notif lain boleh ratusan, tapi yang paling ditunggu tetap satu nama itu.",
      "Lagi capek banget, eh pas lihat chat kamu langsung lupa capeknya.",
      "Katanya jangan terlalu berharap, tapi gimana dong kalau senyum kamu bikin betah.",
      "Dulu biasa aja sama malam minggu, sekarang maunya ngobrol terus sama kamu.",
      "Cuma kamu yang bisa bikin aku senyum-senyum sendiri lihat layar HP.",
      "Kalau ada fitur pin orang di dunia nyata, pasti kamu sudah aku pin paling atas.",
      "Jarak boleh jauh, tapi perhatianku tetap nomor satu buat kamu.",
      "Aneh ya, baru ketemu sebentar tapi kangennya bisa awet seharian.",
      "Semoga harimu selalu baik, sebaik caramu bikin hariku lebih berwarna.",
      "Gak butuh alasan panjang buat sayang, cukup kamu jadi dirimu sendiri.",
      "Kadang bukan tempatnya yang bikin betah, tapi siapa yang ada di sampingnya.",
      "Kalau kamu capek, sini cerita. Aku selalu siap jadi pendengar terbaikmu.",
      "Orang lain sibuk cari bintang, aku udah nemu yang paling terang di sini.",
      "Pesan singkat darimu efeknya lebih manjur daripada secangkir kopi.",
      "Terima kasih sudah jadi alasan kecil yang bikin hariku terasa spesial.",
      "Kalau disuruh pilih ulang, tetap kamu yang aku pilih tanpa ragu.",
    ],
  },
  galau: {
    id: "galau",
    title: "CATATAN GALAU",
    entries: [
      "Lucu ya, dulu cerita tiap malam sampai lupa waktu, sekarang jadi asing tanpa perlu alasan.",
      "Kadang yang paling berat bukan melepaskan, melainkan menerima bahwa kita sudah tidak lagi sama.",
      "Hujan malam ini gak dingin-dingin amat, cuma kenangannya aja yang masih hangat.",
      "Kita pernah sedekat nadi, sebelum akhirnya sejauh notifikasi yang tak pernah berbunyi lagi.",
      "Ada pesan yang sudah diketik panjang lebar, lalu dihapus lagi karena sadar bukan hakku lagi.",
      "Ternyata benar, beberapa orang hanya datang untuk memberi pelajaran, bukan menetap.",
      "Pura-pura lupa itu capek, padahal setiap lagu sedih selalu mengingatkan namamu.",
      "Semoga kamu bahagia di sana, meski bahagiamu sekarang bukan lagi bersamaku.",
      "Yang paling sunyi adalah ramai di luar, tapi kosong di dalam kepala.",
      "Dulu kuanggap rumah, ternyata cuma tempat singgah sementara.",
      "Gak marah kok, cuma kecewa aja sama ekspektasiku sendiri.",
      "Waktu memang menyembuhkan, tapi bekasnya kadang masih terasa saat malam datang.",
      "Ternyata yang paling menyakitkan adalah tahu kapan harus berhenti saat masih ingin bertahan.",
      "Bukan aku gak mau mencoba lagi, cuma hatiku lagi butuh waktu buat pulih.",
      "Terima kasih pernah hadir, meski akhirnya hanya tinggal cerita di arsip chat.",
      "Malam ini cukup dengar lagu pelan, tarik napas, dan ikhlaskan pelan-pelan.",
    ],
  },
};
