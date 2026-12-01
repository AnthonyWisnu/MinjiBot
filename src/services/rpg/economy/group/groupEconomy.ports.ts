import type {
  MemberTransactionAsset,
  MemberTransactionType} from "@prisma/client";
import {
  type GroupClan,
  type GroupMemberProfile,
  type TenantGroup,
} from "@prisma/client";
import type { GroupEventTenantClient } from "../../../group/groupEventState.store";

export interface EconomyProfileStore {
  findOrCreate(groupJid: string, userJid: string, tx?: unknown): Promise<GroupMemberProfile>;
  listAllByGroup(groupJid: string): Promise<GroupMemberProfile[]>;
}

export interface EconomyTxStore {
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
  listMoneyTransactionsSince(
    groupJid: string,
    since: Date,
  ): Promise<{ asset: MemberTransactionAsset; type: MemberTransactionType; amount: bigint }[]>;
}

export interface EconomyTenantStore {
  findByGroupJid(groupJid: string): Promise<TenantGroup | null>;
}

export interface EconomyClanStore {
  listByGroup(groupJid: string): Promise<GroupClan[]>;
}

export interface EconomyTx {
  tenantGroup?: Omit<GroupEventTenantClient, "findUnique"> & {
    findUnique(args: { where: { groupJid: string } }): Promise<Pick<TenantGroup, "groupEventState" | "treasuryBalance"> | null>;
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

export interface EconomyDb {
  $transaction<T>(fn: (tx: EconomyTx) => Promise<T>): Promise<T>;
  tenantGroup?: GroupEventTenantClient;
}
