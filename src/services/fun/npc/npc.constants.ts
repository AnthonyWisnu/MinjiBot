
export const NPC_TICKET_TTL_MS = 15 * 60 * 1000; // 15 menit tiket tembak saat >= 90%
export const NPC_COMPAT_THRESHOLD = 90;
export const NPC_PROPOSE_COST = 500_000n;
export const NPC_DATE_COST = 150_000n;
export const NPC_DATE_XP = 80;
export const NPC_DATE_AFFECTION_EXP = 50;
export const NPC_MARRY_MIN_AFFECTION_LEVEL = 3;
export const NPC_MARRY_COST = 2_000_000n;
export const NPC_MARRY_XP = 350;
export const NPC_MAX_AFFECTION_LEVEL = 10;

export const NPC_SLOT_UPGRADE_COSTS: Record<number, bigint> = {
  2: 2_500_000n,
  3: 7_500_000n,
  4: 20_000_000n,
};

export const DATE_STORIES = [
  "jalan sore di tepi taman bunga sambil minum matcha hangat berdua",
  "nonton film malam di bioskop VIP sambil rebutan popcorn karamel",
  "kulineran ramen tengah malam di kedai favorit sambil ketawa bareng",
  "bermain arkade bareng dan berhasil memenangkan boneka lucu untuknya",
  "duduk santai memandangi bintang di rooftop sambil berbagi cerita masa depan",
  "piknik estetik di bukit sambil menikmati sunset dan angin sore",
] as const;
