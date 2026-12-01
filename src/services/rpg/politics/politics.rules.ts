import type { MemberTransactionType } from "@prisma/client";
import { CLAN_UPGRADE_BASE_COST } from "./politics.constants";
import type { GroupElectionSession, ElectionCandidateSummary } from "./politics.types";

export const TRANSACTION_TYPE_LABELS: Record<MemberTransactionType, string> = {
  INITIAL_BALANCE: "Modal Awal",
  DAILY_REWARD: "Klaim Harian",
  WEEKLY_REWARD: "Bonus Mingguan",
  MONTHLY_REWARD: "Bonus Bulanan",
  LEVEL_UP_REWARD: "Naik Level",
  DEFAULT_LIMIT_TOPUP: "Topup Limit",
  GAME_REWARD: "Hadiah Game/XP",
  LIMIT_PURCHASE_POINT_DEBIT: "Beli Limit (Poin)",
  LIMIT_PURCHASE_LIMIT_CREDIT: "Beli Limit (+)",
  GIFT_SENT: "Kirim Hadiah",
  GIFT_RECEIVED: "Terima Hadiah",
  BANK_DEPOSIT: "Setor ATM",
  BANK_WITHDRAW: "Tarik ATM",
  EXCHANGE_DEBIT: "Tukar Poin (-)",
  EXCHANGE_CREDIT: "Tukar Poin (+)",
  RPG_EARN: "Penghasilan RPG",
  RPG_LOSS: "Biaya/Belanja RPG",
  TAX_DEBIT: "Potongan Pajak",
  TAX_CREDIT: "Setoran Pajak",
  ROB_DEBIT: "Dirampok/Denda",
  ROB_CREDIT: "Hasil Rampok",
  BANSOS_REWARD: "Bansos/Anggaran",
  CRYPTO_BUY: "Beli Kripto",
  CRYPTO_SELL: "Jual Kripto",
  DUEL_STAKE: "Taruhan Duel",
  DUEL_WIN: "Menang Duel",
  FEATURE_RESERVE: "Reservasi Fitur",
  FEATURE_CONSUME: "Pakai Fitur",
  FEATURE_REFUND: "Refund Fitur",
  SUPER_OWNER_ADD: "Admin Tambah",
  SUPER_OWNER_SET: "Admin Atur",
  CORRECTION: "Penyesuaian",
};

export function slugifyClanTarget(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function getClanUpgradeCost(currentLevel: number): bigint {
  const safe = Math.max(1, Math.floor(currentLevel));
  return CLAN_UPGRADE_BASE_COST * BigInt(safe) * BigInt(safe);
}

export function getClanBuffDurationMinutes(clanLevel: number): number {
  return 15 + Math.max(1, clanLevel) * 5;
}

export function getClanBuffXp(clanLevel: number): number {
  return 40 + Math.max(1, clanLevel) * 15;
}

export function getTransactionTypeLabel(type: MemberTransactionType): string {
  return TRANSACTION_TYPE_LABELS[type];
}

export function pruneMapOldest<K, V>(map: Map<K, V>, maxEntries: number): void {
  while (map.size > maxEntries) {
    const firstKey = map.keys().next().value;
    if (firstKey === undefined) break;
    map.delete(firstKey);
  }
}

export function summarizeElectionCandidates(
  session: GroupElectionSession,
): ElectionCandidateSummary[] {
  const tally = new Map<string, number>();
  for (const candidate of session.candidates) {
    tally.set(candidate.userJid, 0);
  }
  for (const candidateJid of session.votes.values()) {
    if (tally.has(candidateJid)) {
      tally.set(candidateJid, (tally.get(candidateJid) ?? 0) + 1);
    }
  }
  const totalVotes = session.votes.size;
  return session.candidates
    .map((candidate, idx) => {
      const votes = tally.get(candidate.userJid) ?? 0;
      const percent = totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0;
      return {
        index: idx + 1,
        userJid: candidate.userJid,
        slogan: candidate.slogan,
        votes,
        percent,
        registeredAt: candidate.registeredAt,
      };
    })
    .sort((a, b) => {
      if (b.votes !== a.votes) return b.votes - a.votes;
      return a.registeredAt - b.registeredAt;
    })
    .map(({ registeredAt: _ignored, ...rest }) => rest);
}
