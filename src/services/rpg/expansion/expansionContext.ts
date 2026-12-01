import { GroupMemberProfileRepository } from "../../../repositories/groupMemberProfile.repository";
import { GroupMemberTransactionRepository } from "../../../repositories/groupMemberTransaction.repository";
import { GroupRedeemCodeRepository } from "../../../repositories/groupRedeemCode.repository";
import { prisma } from "../../../repositories/prismaClient";
import { CryptoMarketService } from "../cryptoMarket.service";
import type { ExpansionProfileStore, ExpansionTxStore, ExpansionRedeemStore, ExpansionDb } from "./expansion.ports";

export abstract class ExpansionContext {
  constructor(
    protected readonly profileRepo: ExpansionProfileStore = new GroupMemberProfileRepository(),
    protected readonly txRepo: ExpansionTxStore = new GroupMemberTransactionRepository(),
    protected readonly redeemRepo: ExpansionRedeemStore = new GroupRedeemCodeRepository(),
    protected readonly cryptoMarket: CryptoMarketService = new CryptoMarketService(),
    protected readonly db: ExpansionDb = prisma,
  ) {}
}
