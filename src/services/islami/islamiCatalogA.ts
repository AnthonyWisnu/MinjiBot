export interface DoaSpec {
  id: string;
  title: string;
  arabic: string;
  latin: string;
  meaning: string;
}

export interface NiatShalatSpec {
  id: string;
  title: string;
  rakaat: string;
  arabic: string;
  latin: string;
  meaning: string;
}

export interface DzikirItem {
  title: string;
  count: string;
  arabic: string;
  latin: string;
  meaning: string;
}

export interface HaditsSpec {
  number: number;
  topic: string;
  narrator: string;
  text: string;
}

export interface KisahNabiSpec {
  id: string;
  name: string;
  title: string;
  summary: string;
  lesson: string;
}

export interface HijriDateInfo {
  gregorianLabel: string;
  hijriLabel: string;
  hijriDay: string;
  hijriMonth: string;
  hijriYear: string;
  specialNote: string | null;
}

export const DOA_HARIAN_LIST: readonly DoaSpec[] = [
  { id: "tidur", title: "Doa Sebelum Tidur", arabic: "بِاسْمِكَ اللّٰهُمَّ اَحْيَا وَاَمُوْتُ", latin: "Bismika Allahumma ahyaa wa amuut.", meaning: "Dengan menyebut nama-Mu ya Allah, aku hidup dan aku mati." },
  { id: "banguntidur", title: "Doa Bangun Tidur", arabic: "اَلْحَمْدُ لِلّٰهِ الَّذِيْ اَحْيَانَا بَعْدَ مَا اَمَاتَنَا وَاِلَيْهِ النُّشُوْرُ", latin: "Alhamdulillahil ladzii ahyaanaa ba'da maa amaatanaa wa ilaihin nusyuur.", meaning: "Segala puji bagi Allah yang telah menghidupkan kami setelah mematikan kami, dan kepada-Nya kami kembali." },
  { id: "makan", title: "Doa Sebelum Makan", arabic: "اَللّٰهُمَّ بَارِكْ لَنَا فِيْمَا رَزَقْتَنَا وَقِنَا عَذَابَ النَّارِ", latin: "Allahumma baarik lanaa fiimaa razaqtanaa wa qinaa 'adzaaban naar.", meaning: "Ya Allah, berkahilah kami dalam rezeki yang Engkau berikan kepada kami dan peliharalah kami dari siksa api neraka." },
  { id: "sesudahmakan", title: "Doa Sesudah Makan", arabic: "اَلْحَمْدُ لِلّٰهِ الَّذِيْ اَطْعَمَنَا وَسَقَانَا وَجَعَلَنَا مِنَ الْمُسْلِمِيْنَ", latin: "Alhamdulillahil ladzii ath'amanaa wa saqaanaa wa ja'alanaa minal muslimiin.", meaning: "Segala puji bagi Allah yang telah memberi kami makan dan minum serta menjadikan kami termasuk orang-orang muslim." },
  { id: "keluarrumah", title: "Doa Keluar Rumah", arabic: "بِسْمِ اللّٰهِ تَوَكَّلْتُ عَلَى اللّٰهِ لَا حَوْلَ وَلَا قُوَّةَ اِلَّا بِاللّٰهِ", latin: "Bismillahi tawakkaltu 'alallah, laa haula wa laa quwwata illaa billaah.", meaning: "Dengan nama Allah aku bertawakal kepada Allah, tiada daya dan kekuatan kecuali dengan pertolongan Allah." },
  { id: "masukrumah", title: "Doa Masuk Rumah", arabic: "بِسْمِ اللّٰهِ وَلَجْنَا وَبِسْمِ اللّٰهِ خَرَجْنَا وَعَلَى رَبِّنَا تَوَكَّلْنَا", latin: "Bismillahi walajnaa wa bismillahi kharajnaa wa 'alaa rabbinaa tawakkalnaa.", meaning: "Dengan nama Allah kami masuk, dengan nama Allah kami keluar, dan kepada Tuhan kami bertawakal." },
  { id: "orangtua", title: "Doa untuk Kedua Orang Tua", arabic: "رَبِّ اغْفِرْ لِيْ وَلِوَالِدَيَّ وَارْحَمْهُمَا كَمَا رَبَّيَانِيْ صَغِيْرًا", latin: "Rabbighfir lii wa liwaalidayya warhamhumaa kamaa rabbayaanii shaghiiraa.", meaning: "Ya Tuhanku, ampunilah aku dan kedua orang tuaku, serta sayangilah keduanya sebagaimana mereka menyayangiku sejak kecil." },
  { id: "belajar", title: "Doa Sebelum Belajar", arabic: "رَبِّ زِدْنِيْ عِلْمًا وَارْزُقْنِيْ فَهْمًا", latin: "Rabbi zidnii 'ilman warzuqnii fahman.", meaning: "Ya Tuhanku, tambahkanlah kepadaku ilmu dan berilah aku kefahaman." },
  { id: "kendaraan", title: "Doa Naik Kendaraan", arabic: "سُبْحَانَ الَّذِيْ سَخَّرَ لَنَا هٰذَا وَمَا كُنَّا لَهُ مُقْرِنِيْنَ وَاِنَّا اِلٰى رَبِّنَا لَمُنْقَلِبُوْنَ", latin: "Subhaanal ladzii sakhkhara lanaa haadzaa wa maa kunnaa lahuu muqriniin, wa innaa ilaa rabbinaa lamunqalibuun.", meaning: "Maha Suci Allah yang telah menundukkan kendaraan ini bagi kami, padahal kami sebelumnya tidak mampu menguasainya, dan sesungguhnya kepada Tuhan kami pasti kembali." },
  { id: "sapujagat", title: "Doa Sapu Jagat (Kebaikan Dunia Akhirat)", arabic: "رَبَّنَا اٰتِنَا فِي الدُّنْيَا حَسَنَةً وَّفِي الْاٰخِرَةِ حَسَنَةً وَّقِنَا عَذَابَ النَّارِ", latin: "Rabbanaa aatinaa fid dunyaa hasanatan wa fil aakhirati hasanatan wa qinaa 'adzaaban naar.", meaning: "Ya Tuhan kami, berilah kami kebaikan di dunia dan kebaikan di akhirat, serta lindungilah kami dari azab neraka." },
  { id: "masukmasjid", title: "Doa Masuk Masjid", arabic: "اَللّٰهُمَّ افْتَحْ لِيْ اَبْوَابَ رَحْمَتِكَ", latin: "Allahummaf tahlii abwaaba rahmatik.", meaning: "Ya Allah, bukakanlah untukku pintu-pintu rahmat-Mu." },
  { id: "keluarmasjid", title: "Doa Keluar Masjid", arabic: "اَللّٰهُمَّ اِنِّيْ اَسْاَلُكَ مِنْ فَضْلِكَ", latin: "Allahumma innii as-aluka min fadhlik.", meaning: "Ya Allah, sesungguhnya aku memohon sebagian dari karunia-Mu." },
  { id: "hujan", title: "Doa Ketika Turun Hujan", arabic: "اَللّٰهُمَّ صَيِّبًا نَافِعًا", latin: "Allahumma shayyiban naafi'aa.", meaning: "Ya Allah, turunkanlah hujan yang bermanfaat." },
  { id: "bercermin", title: "Doa Ketika Bercermin", arabic: "اَللّٰهُمَّ كَمَا حَسَّنْتَ خَلْقِيْ فَحَسِّنْ خُلُقِيْ", latin: "Allahumma kamaa hassanta khalqii fahassin khuluqii.", meaning: "Ya Allah, sebagaimana Engkau telah memperindah rupaku, maka perindahlah pula akhlakku." },
  { id: "ketenangan", title: "Doa Kelapangan Hati", arabic: "رَبِّ اشْرَحْ لِيْ صَدْرِيْ وَيَسِّرْ لِيْ اَمْرِيْ", latin: "Rabbisyrah lii shadrii wa yassir lii amrii.", meaning: "Ya Tuhanku, lapangkanlah dadaku dan mudahkanlah urusanku." },
];

export const NIAT_SHALAT_LIST: readonly NiatShalatSpec[] = [
  { id: "subuh", title: "Niat Shalat Subuh", rakaat: "2 Rakaat", arabic: "اُصَلِّيْ فَرْضَ الصُّبْحِ رَكْعَتَيْنِ مُسْتَقْبِلَ الْقِبْلَةِ اَدَاءً لِلّٰهِ تَعَالَى", latin: "Ushalli fardhash shubhi rak'ataini mustaqbilal qiblati adaa-an lillaahi ta'aalaa.", meaning: "Aku berniat shalat fardhu Subuh dua rakaat menghadap kiblat tepat waktu karena Allah Ta'ala." },
  { id: "dzuhur", title: "Niat Shalat Dzuhur", rakaat: "4 Rakaat", arabic: "اُصَلِّيْ فَرْضَ الظُّهْرِ اَرْبَعَ رَكَعَاتٍ مُسْتَقْبِلَ الْقِبْلَةِ اَدَاءً لِلّٰهِ تَعَالَى", latin: "Ushalli fardhazh zhuhri arba'a raka'aatin mustaqbilal qiblati adaa-an lillaahi ta'aalaa.", meaning: "Aku berniat shalat fardhu Dzuhur empat rakaat menghadap kiblat tepat waktu karena Allah Ta'ala." },
  { id: "ashar", title: "Niat Shalat Ashar", rakaat: "4 Rakaat", arabic: "اُصَلِّيْ فَرْضَ الْعَصْرِ اَرْبَعَ رَكَعَاتٍ مُسْتَقْبِلَ الْقِبْلَةِ اَدَاءً لِلّٰهِ تَعَالَى", latin: "Ushalli fardhal 'ashri arba'a raka'aatin mustaqbilal qiblati adaa-an lillaahi ta'aalaa.", meaning: "Aku berniat shalat fardhu Ashar empat rakaat menghadap kiblat tepat waktu karena Allah Ta'ala." },
  { id: "maghrib", title: "Niat Shalat Maghrib", rakaat: "3 Rakaat", arabic: "اُصَلِّيْ فَرْضَ الْمَغْرِبِ ثَلَاثَ رَكَعَاتٍ مُسْتَقْبِلَ الْقِبْلَةِ اَدَاءً لِلّٰهِ تَعَالَى", latin: "Ushalli fardhal maghribi tsalaatsa raka'aatin mustaqbilal qiblati adaa-an lillaahi ta'aalaa.", meaning: "Aku berniat shalat fardhu Maghrib tiga rakaat menghadap kiblat tepat waktu karena Allah Ta'ala." },
  { id: "isya", title: "Niat Shalat Isya", rakaat: "4 Rakaat", arabic: "اُصَلِّيْ فَرْضَ الْعِشَاءِ اَرْبَعَ رَكَعَاتٍ مُسْتَقْبِلَ الْقِبْلَةِ اَدَاءً لِلّٰهِ تَعَالَى", latin: "Ushalli fardhal 'isyaa-i arba'a raka'aatin mustaqbilal qiblati adaa-an lillaahi ta'aalaa.", meaning: "Aku berniat shalat fardhu Isya empat rakaat menghadap kiblat tepat waktu karena Allah Ta'ala." },
  { id: "jumat", title: "Niat Shalat Jumat (Makmum)", rakaat: "2 Rakaat", arabic: "اُصَلِّيْ فَرْضَ الْجُمُعَةِ رَكْعَتَيْنِ مُسْتَقْبِلَ الْقِبْلَةِ اَدَاءً مَاْمُوْمًا لِلّٰهِ تَعَالَى", latin: "Ushalli fardhal jumu'ati rak'ataini mustaqbilal qiblati adaa-an ma'muuman lillaahi ta'aalaa.", meaning: "Aku berniat shalat fardhu Jumat dua rakaat menghadap kiblat sebagai makmum karena Allah Ta'ala." },
  { id: "dhuha", title: "Niat Shalat Sunnah Dhuha", rakaat: "2 Rakaat", arabic: "اُصَلِّيْ سُنَّةَ الضُّحٰى رَكْعَتَيْنِ لِلّٰهِ تَعَالَى", latin: "Ushalli sunnatadh dhuhaa rak'ataini lillaahi ta'aalaa.", meaning: "Aku berniat shalat sunnah Dhuha dua rakaat karena Allah Ta'ala." },
  { id: "tahajud", title: "Niat Shalat Sunnah Tahajud", rakaat: "2 Rakaat", arabic: "اُصَلِّيْ سُنَّةَ التَّهَجُّدِ رَكْعَتَيْنِ لِلّٰهِ تَعَالَى", latin: "Ushalli sunnatat tahajjudi rak'ataini lillaahi ta'aalaa.", meaning: "Aku berniat shalat sunnah Tahajud dua rakaat karena Allah Ta'ala." },
];

export const DZIKIR_LIST: readonly DzikirItem[] = [
  { title: "Istighfar", count: "3x / 100x", arabic: "اَسْتَغْفِرُ اللّٰهَ الْعَظِيْمَ", latin: "Astaghfirullahal 'azhiim.", meaning: "Aku memohon ampun kepada Allah Yang Maha Agung." },
  { title: "Tasbih", count: "33x", arabic: "سُبْحَانَ اللّٰهِ", latin: "Subhaanallah.", meaning: "Maha Suci Allah." },
  { title: "Tahmid", count: "33x", arabic: "اَلْحَمْدُ لِلّٰهِ", latin: "Alhamdulillah.", meaning: "Segala puji bagi Allah." },
  { title: "Takbir", count: "33x", arabic: "اَللّٰهُ اَكْبَرُ", latin: "Allahu Akbar.", meaning: "Allah Maha Besar." },
  { title: "Tahlil Penutup", count: "1x / 10x", arabic: "لَا اِلٰهَ اِلَّا اللّٰهُ وَحْدَهُ لَا شَرِيْكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ وَهُوَ عَلٰى كُلِّ شَيْءٍ قَدِيْرٌ", latin: "Laa ilaaha illallahu wahdahu laa syariika lah, lahul mulku wa lahul hamdu wa huwa 'alaa kulli syai-in qadiir.", meaning: "Tiada sesembahan yang berhak disembah selain Allah semata, tiada sekutu bagi-Nya. Milik-Nya kerajaan dan segala pujian, dan Dia Maha Kuasa atas segala sesuatu." },
  { title: "Shalawat Nabi", count: "10x", arabic: "اَللّٰهُمَّ صَلِّ عَلٰى سَيِّدِنَا مُحَمَّدٍ وَعَلٰى اٰلِ سَيِّدِنَا مُحَمَّدٍ", latin: "Allahumma shalli 'alaa sayyidinaa Muhammad wa 'alaa aali sayyidinaa Muhammad.", meaning: "Ya Allah, limpahkanlah shalawat kepada Nabi Muhammad dan keluarga Nabi Muhammad." },
];
