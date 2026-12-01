import type { MemberTransactionAsset, MemberTransactionType} from "@prisma/client";
import { type GroupMemberProfile, type TenantGroup } from "@prisma/client";

export interface RpgProfileStore {
  findOrCreate(groupJid: string, userJid: string, tx?: unknown): Promise<GroupMemberProfile>;
  findByGroupAndUser(
    groupJid: string,
    userJid: string,
    tx?: unknown,
  ): Promise<GroupMemberProfile | null>;
  listTopByWealth?(groupJid: string, limit?: number): Promise<GroupMemberProfile[]>;
  listAllByGroup?(groupJid: string): Promise<GroupMemberProfile[]>;
}

export interface RpgTenantStore {
  findByTenantCode(tenantCode: string): Promise<TenantGroup | null>;
  findByGroupJid(groupJid: string): Promise<TenantGroup | null>;
}

export interface RpgTxStore {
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
      note?: string;
    },
    tx?: unknown,
  ): Promise<unknown>;
}

export interface RpgTx {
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
  tenantGroup: {
    findUnique(args: { where: { groupJid: string } }): Promise<TenantGroup | null>;
    update(args: {
      where: { groupJid: string };
      data: Record<string, unknown>;
    }): Promise<TenantGroup>;
  };
}

export interface RpgDb {
  $transaction<T>(fn: (tx: RpgTx) => Promise<T>): Promise<T>;
  tenantGroup: {
    findUnique(args: { where: { groupJid: string } }): Promise<TenantGroup | null>;
  };
}
