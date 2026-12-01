import type {
  MemberTransactionAsset,
  MemberTransactionType,
  Prisma} from "@prisma/client";
import {
  type GroupMemberProfile,
  type TenantGroup,
} from "@prisma/client";

export interface ArenaProfileStore {
  findOrCreate(groupJid: string, userJid: string, tx?: unknown): Promise<GroupMemberProfile>;
  listRecentActiveProfiles(
    groupJid: string,
    excludeUserJid: string,
    limit?: number,
  ): Promise<GroupMemberProfile[]>;
  listAllByGroup?(groupJid: string): Promise<GroupMemberProfile[]>;
}

export interface ArenaTxStore {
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
      correlationId?: string;
      idempotencyKey?: string;
      note?: string;
    },
    tx?: unknown,
  ): Promise<unknown>;
  findByIdempotencyKey?(key: string): Promise<object | null>;
}

export interface ArenaTx {
  groupMemberProfile: {
    update(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }): Promise<GroupMemberProfile>;
    updateMany(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }): Promise<{ count: number }>;
    findUniqueOrThrow(args: { where: Record<string, unknown> }): Promise<GroupMemberProfile>;
  };
  tenantGroup?: {
    findUnique(args: { where: { groupJid: string } }): Promise<TenantGroup | null>;
    update(args: {
      where: { groupJid: string };
      data: Record<string, unknown>;
    }): Promise<TenantGroup>;
  };
}

export interface ArenaDb {
  $transaction<T>(fn: (tx: ArenaTx) => Promise<T>): Promise<T>;
  tenantGroup?: {
    findUnique(args: { where: { groupJid: string } }): Promise<TenantGroup | null>;
    findMany?(args?: {
      where?: { groupEventState?: { not: typeof Prisma.DbNull } };
      select?: { groupJid: true; groupEventState: true };
    }): Promise<Pick<TenantGroup, "groupJid" | "groupEventState">[]>;
    update?(args: {
      where: { groupJid: string };
      data: Record<string, unknown>;
    }): Promise<TenantGroup>;
  };
}
