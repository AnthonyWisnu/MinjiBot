import { GroupMemberProfileRepository } from "../../../repositories/groupMemberProfile.repository";
import { GroupMemberTransactionRepository } from "../../../repositories/groupMemberTransaction.repository";
import { prisma } from "../../../repositories/prismaClient";
import type { WalletProfileStore, WalletTxStore, WalletDb } from "./wallet.ports";

export abstract class WalletContext {
  constructor(
    protected readonly profileRepo: WalletProfileStore = new GroupMemberProfileRepository(),
    protected readonly txRepo: WalletTxStore = new GroupMemberTransactionRepository(),
    protected readonly db: WalletDb = prisma,
  ) {}

  protected abstract assertPositiveSafeBigInt(amount: bigint): void;
}
