import { GroupMemberProfileRepository } from "../../../../repositories/groupMemberProfile.repository";
import { GroupMemberTransactionRepository } from "../../../../repositories/groupMemberTransaction.repository";
import { prisma } from "../../../../repositories/prismaClient";
import { TenantGroupRepository } from "../../../../repositories/tenantGroup.repository";
import { defaultRandom, type RandomProvider } from "../../../member/randomProvider";
import type { RpgProfileStore, RpgTenantStore, RpgTxStore, RpgDb } from "./rpgEconomy.ports";

export abstract class RpgEconomyContext {
  constructor(
    protected readonly profileRepo: RpgProfileStore = new GroupMemberProfileRepository(),
    protected readonly txRepo: RpgTxStore = new GroupMemberTransactionRepository(),
    protected readonly random: RandomProvider = defaultRandom,
    protected readonly db: RpgDb = prisma,
    protected readonly tenantRepo: RpgTenantStore = new TenantGroupRepository(),
  ) {}
}
