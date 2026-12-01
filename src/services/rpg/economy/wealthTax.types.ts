import type { MemberTransactionAsset, MemberTransactionType} from "@prisma/client";
import { type GroupMemberProfile } from "@prisma/client";
import type { MemberRpgState } from "../rpgState";

export interface AutoWealthTaxTx {
  groupMemberProfile?: {
    updateMany(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }): Promise<{ count: number }>;
    findMany?(args: { where: Record<string, unknown> }): Promise<GroupMemberProfile[]>;
  };
  tenantGroup?: {
    findUnique(args: { where: { groupJid: string } }): Promise<{ treasuryBalance?: bigint } | null>;
    update(args: {
      where: { groupJid: string };
      data: { treasuryBalance: bigint };
    }): Promise<unknown>;
  };
  groupMemberTransaction?: {
    createMany(args: {
      data: {
        profileId: string;
        groupJid: string;
        userJid: string;
        asset: MemberTransactionAsset;
        type: MemberTransactionType;
        amount: number | bigint;
        balanceBefore: number | bigint;
        balanceAfter: number | bigint;
        correlationId: string;
        idempotencyKey?: string;
        note?: string;
      }[];
    }): Promise<{ count: number }>;
  };
}

export interface AutoWealthTaxTxRepo {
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

export interface AutoWealthTaxOutcome {
  taxPaid: bigint;
  depositoDebit: bigint;
  pendingTaxAdded: bigint;
  pendingTaxAfter: bigint;
  walletAfter: bigint;
  bankAfter: bigint;
  nextState: MemberRpgState;
}
