import type { MemberTransactionAsset, MemberTransactionType} from "@prisma/client";
import { type GroupMemberProfile } from "@prisma/client";
import type { AutoWealthTaxTx } from "../../rpg/autoWealthTax";

export interface WalletProfileStore {
  findOrCreate(groupJid: string, userJid: string, tx?: unknown): Promise<GroupMemberProfile>;
}

export interface WalletTxStore {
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

export interface WalletTx {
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

export interface WalletDb {
  $transaction<T>(fn: (tx: WalletTx) => Promise<T>): Promise<T>;
}
