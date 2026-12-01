import type {
  MemberTransactionAsset,
  MemberTransactionType} from "@prisma/client";
import {
  type GroupClan,
  type GroupMemberProfile,
  type GroupMemberTransaction,
  type TenantGroup,
} from "@prisma/client";
import type { TopPrestigeEntry } from "../careerPrestige.service";

export interface PoliticsProfileStore {
  findOrCreate(groupJid: string, userJid: string, tx?: unknown): Promise<GroupMemberProfile>;
  findByGroupAndUser(
    groupJid: string,
    userJid: string,
    tx?: unknown,
  ): Promise<GroupMemberProfile | null>;
  listRecentActiveProfiles(
    groupJid: string,
    excludeUserJid: string,
    limit?: number,
  ): Promise<GroupMemberProfile[]>;
  listAllByGroup?(groupJid: string): Promise<GroupMemberProfile[]>;
  listByGroupAndUsers(
    groupJid: string,
    userJids: string[],
    tx?: unknown,
  ): Promise<GroupMemberProfile[]>;
  listTopByWealth(groupJid: string, limit?: number): Promise<GroupMemberProfile[]>;
  listTopByExperience(groupJid: string, limit?: number): Promise<GroupMemberProfile[]>;
  listTopByLevel(groupJid: string, limit?: number): Promise<GroupMemberProfile[]>;
  listTopByGamesWon(groupJid: string, limit?: number): Promise<GroupMemberProfile[]>;
  listTopByDonated(
    groupJid: string,
    limit?: number,
  ): Promise<{ profile: GroupMemberProfile; totalDonated: bigint }[]>;
  listTopByStreak(groupJid: string, limit?: number): Promise<GroupMemberProfile[]>;
  getPositionByWealth(groupJid: string, userJid: string): Promise<number>;
  getPositionByExperience(groupJid: string, userJid: string): Promise<number>;
  getPositionByLevel(groupJid: string, userJid: string): Promise<number>;
}

export interface PoliticsTxStore {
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
  listByProfile(profileId: string, limit?: number): Promise<GroupMemberTransaction[]>;
}

export interface PoliticsClanStore {
  findBySlug(groupJid: string, slug: string): Promise<GroupClan | null>;
  listByGroup(groupJid: string): Promise<GroupClan[]>;
  findByMember(groupJid: string, userJid: string): Promise<GroupClan | null>;
  update(
    id: string,
    data: {
      leaderJid?: string;
      memberJids?: string[];
      treasuryBalance?: bigint | { increment?: bigint; decrement?: bigint };
      level?: number | { increment: number };
      warWins?: number | { increment: number };
    },
  ): Promise<GroupClan>;
}

export interface PoliticsPrestigeStore {
  listTopPrestige(groupJid: string, limit?: number): Promise<TopPrestigeEntry[]>;
}

export interface PoliticsTx {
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
    findUnique(args: { where: { groupJid: string } }): Promise<TenantGroup | null>;
    update(args: {
      where: { groupJid: string };
      data: Record<string, unknown>;
    }): Promise<TenantGroup>;
    updateMany?(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }): Promise<{ count: number }>;
  };
  groupClan?: {
    updateMany(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }): Promise<{ count: number }>;
    findUniqueOrThrow(args: { where: { id: string } }): Promise<GroupClan>;
  };
}

export interface PoliticsDb {
  $transaction<T>(fn: (tx: PoliticsTx) => Promise<T>): Promise<T>;
  tenantGroup?: {
    findUnique(args: { where: { groupJid: string } }): Promise<TenantGroup | null>;
    update?(args: {
      where: { groupJid: string };
      data: Record<string, unknown>;
    }): Promise<TenantGroup>;
  };
}
