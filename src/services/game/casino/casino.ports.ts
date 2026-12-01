import type { MemberTransactionAsset, MemberTransactionType} from "@prisma/client";
import { type GroupMemberProfile } from "@prisma/client";
import type { AutoWealthTaxTx } from "../../rpg/economy/wealthTax.types";

export interface CasinoProfileStore {
  findOrCreate(groupJid: string, userJid: string, tx?: unknown): Promise<GroupMemberProfile>;
}

export interface CasinoTxStore {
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

export interface CasinoTx {
  tenantGroup?: AutoWealthTaxTx["tenantGroup"];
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
}

export interface CasinoDb {
  $transaction<T>(fn: (tx: CasinoTx) => Promise<T>): Promise<T>;
}
