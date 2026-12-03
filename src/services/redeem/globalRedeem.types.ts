import type {
  GlobalRedeemCode,
  GroupMemberProfile,
  MemberTransactionAsset,
  MemberTransactionType,
  Prisma,
  TenantGroup,
} from "@prisma/client";

import type { CreateGlobalRedeemRecordInput } from "../../repositories/globalRedeemCode.repository";
import type { CrateType } from "../rpg/rpgState";

export type GlobalRedeemScope = "ALL" | "GROUP" | "NON_GLOBAL";
export type GlobalRedeemPresetId = "sapa" | "weekend" | "kompensasi" | "sultan" | "mystery";

export interface GlobalRedeemRewards {
  limit: number;
  money: bigint;
  points: number;
  xp: number;
  crates: Partial<Record<CrateType, number>>;
  items: Record<string, number>;
}

export interface CreateGlobalRedeemInput {
  code: string;
  createdBy: string;
  scope: GlobalRedeemScope;
  targetTenantCode?: string | null;
  rewards: GlobalRedeemRewards;
  isMystery: boolean;
  minLevel: number;
  maxClaims: number;
  durationMs: number | null;
  autoBroadcast: boolean;
  useHidetag: boolean;
  now?: Date;
}

export interface GlobalRedeemResult {
  code: string;
  scope: GlobalRedeemScope;
  rewards: GlobalRedeemRewards;
  mysteryTierLabel?: string;
  claimsUsed: number;
  maxClaims: number;
  currentLimit: number;
  currentMoney: bigint;
  currentPoints: number;
  currentXp: number;
  currentLevel: number;
}

export interface GlobalRedeemBroadcastFailure {
  groupJid: string;
  tenantCode: string;
  groupName: string | null;
  reason: string;
}

export interface GlobalRedeemBroadcastReport {
  code: string;
  totalGroups: number;
  sentCount: number;
  failedCount: number;
  totalMentioned: number;
  useHidetag: boolean;
  failures: GlobalRedeemBroadcastFailure[];
}

export interface GlobalRedeemCreationOutcome {
  record: GlobalRedeemCode;
  rewards: GlobalRedeemRewards;
  autoBroadcast: boolean;
  useHidetag: boolean;
}

export interface GlobalRedeemCodeStore {
  lockByCode?(tx: unknown, code: string): Promise<void>;
  findByCode(code: string, tx?: unknown): Promise<GlobalRedeemCode | null>;
  listRecent(limit?: number): Promise<GlobalRedeemCode[]>;
  listActiveForGroup(
    groupJid: string,
    excludedFromGlobal: boolean,
    now?: Date,
    limit?: number,
  ): Promise<GlobalRedeemCode[]>;
  create(input: CreateGlobalRedeemRecordInput, tx?: unknown): Promise<GlobalRedeemCode>;
  recordClaim(id: string, claimedByJids: string[], tx?: unknown): Promise<GlobalRedeemCode>;
  deactivateByCode(code: string): Promise<GlobalRedeemCode | null>;
  updateById?(id: string, data: Prisma.GlobalRedeemCodeUpdateInput, tx?: unknown): Promise<GlobalRedeemCode>;
}

export interface GlobalRedeemProfileStore {
  findOrCreate(groupJid: string, userJid: string, tx?: unknown): Promise<GroupMemberProfile>;
}

export interface GlobalRedeemTxStore {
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
      metadata?: Prisma.InputJsonValue;
    },
    tx?: unknown,
  ): Promise<unknown>;
}

export interface GlobalRedeemTenantStore {
  findByGroupJid(groupJid: string): Promise<TenantGroup | null>;
  findByTenantCode(tenantCode: string): Promise<TenantGroup | null>;
  listActive(now?: Date): Promise<TenantGroup[]>;
}

export interface GlobalRedeemTx {
  groupMemberProfile: {
    update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<GroupMemberProfile>;
    updateMany(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }): Promise<{ count: number }>;
  };
}

export interface GlobalRedeemDb {
  $transaction<T>(fn: (tx: GlobalRedeemTx) => Promise<T>): Promise<T>;
}

export interface BroadcastSocketLike {
  groupMetadata?(groupJid: string): Promise<{ participants: { id: string }[] }>;
  sendMessage(
    jid: string,
    content: { text: string; mentions?: string[] },
  ): Promise<unknown>;
}
