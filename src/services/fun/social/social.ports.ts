import type {
  MemberTransactionAsset,
  MemberTransactionType} from "@prisma/client";
import {
  type GroupClan,
  type GroupMemberProfile,
  type Prisma,
} from "@prisma/client";

export interface SocialProfileStore {
  findOrCreate(groupJid: string, userJid: string, tx?: unknown): Promise<GroupMemberProfile>;
  findByGroupAndUser(
    groupJid: string,
    userJid: string,
    tx?: unknown,
  ): Promise<GroupMemberProfile | null>;
}

export interface SocialTxStore {
  create(
    data: {
      profileId: string;
      groupJid: string;
      userJid: string;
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

export interface SocialClanStore {
  findBySlug(groupJid: string, slug: string): Promise<GroupClan | null>;
  listByGroup(groupJid: string): Promise<GroupClan[]>;
  countByGroup(groupJid: string): Promise<number>;
  findByMember(groupJid: string, userJid: string): Promise<GroupClan | null>;
  create(data: {
    groupJid: string;
    name: string;
    slug: string;
    leaderJid: string;
    memberJids: string[];
  }): Promise<GroupClan>;
  update(
    id: string,
    data: {
      leaderJid?: string;
      memberJids?: string[];
      treasuryBalance?: bigint | { increment: bigint };
    },
  ): Promise<GroupClan>;
  deleteById(id: string): Promise<void>;
}

export interface SocialTx {
  tenantGroup?: {
    findUnique(args: {
      where: { groupJid: string };
    }): Promise<{ groupEventState?: Prisma.JsonValue | null; treasuryBalance?: bigint } | null>;
    update(args: { where: { groupJid: string }; data: Record<string, unknown> }): Promise<unknown>;
  };
  groupMemberProfile: {
    update(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }): Promise<GroupMemberProfile>;
    updateMany?(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }): Promise<{ count: number }>;
    findUniqueOrThrow?(args: { where: Record<string, unknown> }): Promise<GroupMemberProfile>;
  };
  groupClan?: {
    count?(args: { where: { groupJid: string } }): Promise<number>;
    findUnique?(args: { where: { groupJid_slug: { groupJid: string; slug: string } } }): Promise<GroupClan | null>;
    findMany?(args: { where: { groupJid: string } }): Promise<GroupClan[]>;
    create?(args: {
      data: {
        groupJid: string;
        name: string;
        slug: string;
        leaderJid: string;
        memberJids: string[];
      };
    }): Promise<GroupClan>;
    update(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }): Promise<GroupClan>;
    delete?(args: { where: { id: string } }): Promise<unknown>;
  };
}
