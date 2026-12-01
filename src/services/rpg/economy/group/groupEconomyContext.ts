import { GroupClanRepository } from "../../../../repositories/groupClan.repository";
import { GroupMemberProfileRepository } from "../../../../repositories/groupMemberProfile.repository";
import { GroupMemberTransactionRepository } from "../../../../repositories/groupMemberTransaction.repository";
import { prisma } from "../../../../repositories/prismaClient";
import { TenantGroupRepository } from "../../../../repositories/tenantGroup.repository";
import type { ActiveGroupXpEvent } from "../../../group/groupXpEvent.cache";
import type {
  EconomyProfileStore,
  EconomyTxStore,
  EconomyTenantStore,
  EconomyClanStore,
  EconomyDb,
} from "./groupEconomy.ports";

export abstract class GroupEconomyContext {
  constructor(
    protected readonly profileRepo: EconomyProfileStore = new GroupMemberProfileRepository(),
    protected readonly txRepo: EconomyTxStore = new GroupMemberTransactionRepository(),
    protected readonly tenantRepo: EconomyTenantStore = new TenantGroupRepository(),
    protected readonly clanRepo: EconomyClanStore = new GroupClanRepository(),
    protected readonly db: EconomyDb = prisma,
  ) {}

  abstract getXpEventStatus(groupJid: string, now?: Date): Promise<ActiveGroupXpEvent | null>;
}
