import type {
  GroupMemberProfile,
  MemberTransactionAsset,
  MemberTransactionType,
  Prisma,
  TenantAuditAction,
} from "@prisma/client";
import type { PrismaTransactionClient } from "../../../repositories/prismaClient";

export interface AdminResult {
  targetJid: string;
  asset: string;
  before: number;
  after: number;
}

export interface MoneyAdminResult {
  targetJid: string;
  asset: string;
  before: bigint;
  after: bigint;
}

export interface MaxAccountResult {
  targetJid: string;
  level: number;
  experience: number;
  moneyBalance: bigint;
  bankBalance: bigint;
  pointsBalance: number;
  limitBalance: number;
  propertiesCount: number;
  depositoPrincipal: bigint;
}

export interface AddLimitAllResult {
  groupJid: string;
  amount: number;
  affectedCount: number;
}

export interface MemberInfo {
  profile: GroupMemberProfile;
  rank: string;
}

export interface AdminProfileStore {
  findByGroupAndUser(groupJid: string, userJid: string, tx?: unknown): Promise<GroupMemberProfile | null>;
  findOrCreate?(groupJid: string, userJid: string, tx?: unknown): Promise<GroupMemberProfile>;
  addLimitToAll(groupJid: string, amount: number): Promise<{ count: number }>;
}

export interface AdminTxStore {
  create(
    data: {
      profileId: string;
      groupJid: string;
      userJid: string;
      actorJid?: string;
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

export interface AdminDb {
  $transaction<T>(fn: (tx: PrismaTransactionClient) => Promise<T>): Promise<T>;
}

export interface AdminAuditStore {
  create(input: {
    groupJid?: string;
    actorJid?: string;
    action: TenantAuditAction;
    metadata?: Prisma.InputJsonValue;
  }): Promise<unknown>;
}

export interface AdminEconomyService {
  creditPoints(input: {
    groupJid: string;
    userJid: string;
    amount: number;
    type: "SUPER_OWNER_ADD";
  }): Promise<GroupMemberProfile>;
  setPoints(input: { groupJid: string; userJid: string; amount: number }): Promise<GroupMemberProfile>;
  creditLimit(input: {
    groupJid: string;
    userJid: string;
    amount: number;
    type: "SUPER_OWNER_ADD";
  }): Promise<GroupMemberProfile>;
  setLimit(input: { groupJid: string; userJid: string; amount: number }): Promise<GroupMemberProfile>;
  creditXp(input: {
    groupJid: string;
    userJid: string;
    amount: number;
    type: "SUPER_OWNER_ADD";
  }): Promise<GroupMemberProfile>;
  setXp(input: { groupJid: string; userJid: string; amount: number }): Promise<GroupMemberProfile>;
}
