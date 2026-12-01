import type {
  MemberTransactionAsset,
  MemberTransactionType,
  Prisma} from "@prisma/client";
import {
  type GroupMemberProfile,
  type GroupRedeemCode,
} from "@prisma/client";

export interface ExpansionProfileStore {
  findOrCreate(groupJid: string, userJid: string, tx?: unknown): Promise<GroupMemberProfile>;
}

export interface ExpansionTxStore {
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

export interface ExpansionRedeemStore {
  countByCreatorSince?(groupJid: string, actorJid: string, since: Date, tx?: unknown): Promise<number>;
  findByGroupAndCode(groupJid: string, code: string, tx?: unknown): Promise<GroupRedeemCode | null>;
  listByGroup(groupJid: string, limit?: number): Promise<GroupRedeemCode[]>;
  create(
    data: {
      groupJid: string;
      code: string;
      rewardLimit: number;
      rewardMoney: bigint;
      rewardPoints?: number;
      nonGlobalEvent?: boolean;
      maxClaims: number;
      createdBy: string;
      expiresAt?: Date | null;
      createdAt?: Date;
    },
    tx?: unknown,
  ): Promise<GroupRedeemCode>;
  updateClaimedBy(id: string, claimedByJids: string[], tx?: unknown): Promise<GroupRedeemCode>;
}

export interface ExpansionTx {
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
  tenantGroup?: {
    findUnique(args: { where: { groupJid: string } }): Promise<{
      treasuryBalance: bigint;
      excludedFromGlobal?: boolean;
      groupEventState?: Prisma.JsonValue | null;
    } | null>;
    update(args: {
      where: { groupJid: string };
      data: { treasuryBalance: bigint; groupEventState?: Prisma.InputJsonValue };
    }): Promise<unknown>;
  };
}

export interface ExpansionDb {
  $transaction<T>(fn: (tx: ExpansionTx) => Promise<T>): Promise<T>;
}
