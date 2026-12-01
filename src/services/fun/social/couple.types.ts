import type { GroupMemberProfile } from "@prisma/client";

export interface PendingProposal {
  groupJid: string;
  proposerJid: string;
  targetJid: string;
  expiresAt: number;
}

export interface CoupleAcceptResult {
  proposerJid: string;
  targetJid: string;
  bonusMoney: bigint;
  bonusXp: number;
}

export interface CoupleStatusResult {
  userJid: string;
  partnerJid: string | null;
  partnerSince: Date | null;
  durationText: string | null;
}

export interface CoupleProfileStore {
  findOrCreate(groupJid: string, userJid: string, tx?: unknown): Promise<GroupMemberProfile>;
  findByGroupAndUser(
    groupJid: string,
    userJid: string,
    tx?: unknown,
  ): Promise<GroupMemberProfile | null>;
}

interface CoupleTx {
  groupMemberProfile: {
    update(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }): Promise<GroupMemberProfile>;
  };
}

export interface CoupleDb {
  $transaction<T>(fn: (tx: CoupleTx) => Promise<T>): Promise<T>;
}
