import type { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { type GroupMemberProfile } from "@prisma/client";
import type { AutoWealthTaxTx } from "../autoWealthTax";

export interface CareerProfileStore {
  findOrCreate(groupJid: string, userJid: string, tx?: unknown): Promise<GroupMemberProfile>;
  getPositionByWealth(groupJid: string, userJid: string): Promise<number>;
}

export interface CareerTxStore {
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

export interface CareerTx {
  tenantGroup?: AutoWealthTaxTx["tenantGroup"];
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

export interface CareerDb {
  $transaction<T>(fn: (tx: CareerTx) => Promise<T>): Promise<T>;
  groupMemberProfile: {
    findMany(args: { where: Record<string, unknown> }): Promise<GroupMemberProfile[]>;
  };
}
