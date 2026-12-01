import type {
  MemberTransactionAsset,
  MemberTransactionType} from "@prisma/client";
import {
  type GroupMemberProfile,
  type HeavyFeatureType,
} from "@prisma/client";

// Minimal interface for the Prisma client used by this service.
// Allows injection of a mock in tests.
export interface TransactionalDb {
  $transaction<T>(fn: (tx: PrismaTx) => Promise<T>): Promise<T>;
}

export interface PrismaTx {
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

// Profile store interface for dependency injection and testing.
export interface ProfileStore {
  findOrCreate(groupJid: string, userJid: string, tx?: unknown): Promise<GroupMemberProfile>;
  findByGroupAndUser(
    groupJid: string,
    userJid: string,
    tx?: unknown,
  ): Promise<GroupMemberProfile | null>;
  findActiveByUser(userJid: string, now?: Date): Promise<GroupMemberProfile[]>;
}

// Transaction ledger store interface.
export interface TxStore {
  create(
    data: {
      profileId: string;
      groupJid: string;
      userJid: string;
      actorJid?: string;
      targetUserJid?: string;
      asset: MemberTransactionAsset;
      type: MemberTransactionType;
      amount: number | bigint;
      balanceBefore?: number | bigint;
      balanceAfter?: number | bigint;
      feature?: HeavyFeatureType;
      correlationId?: string;
      idempotencyKey?: string;
      note?: string;
    },
    tx?: unknown,
  ): Promise<unknown>;
  findByIdempotencyKey(key: string, tx?: unknown): Promise<object | null>;
  findByCorrelationId?(
    correlationId: string,
    tx?: unknown,
  ): Promise<{ type: MemberTransactionType }[]>;
}
