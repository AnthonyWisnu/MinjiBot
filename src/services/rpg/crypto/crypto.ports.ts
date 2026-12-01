import type { MemberTransactionAsset, MemberTransactionType} from "@prisma/client";
import { type GroupMemberProfile } from "@prisma/client";

export interface CryptoProfileStore {
  findOrCreate(groupJid: string, userJid: string, tx?: unknown): Promise<GroupMemberProfile>;
}

export interface CryptoTxStore {
  create(
    data: {
      profileId: string;
      groupJid: string;
      userJid: string;
      asset: MemberTransactionAsset;
      type: MemberTransactionType;
      amount: number | bigint;
      balanceBefore?: number | bigint;
      balanceAfter?: number | bigint;
      correlationId?: string;
      note?: string;
    },
    tx?: unknown,
  ): Promise<unknown>;
}

export interface CryptoTx {
  tenantGroup?: {
    findUnique(args: { where: { groupJid: string } }): Promise<{ treasuryBalance: bigint } | null>;
    update(args: {
      where: { groupJid: string };
      data: { treasuryBalance: bigint };
    }): Promise<unknown>;
  };
  groupMemberProfile: {
    updateMany(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }): Promise<{ count: number }>;
    findUniqueOrThrow(args: { where: Record<string, unknown> }): Promise<GroupMemberProfile>;
    update(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }): Promise<GroupMemberProfile>;
  };
}

export interface CryptoDb {
  $transaction<T>(fn: (tx: CryptoTx) => Promise<T>): Promise<T>;
}
